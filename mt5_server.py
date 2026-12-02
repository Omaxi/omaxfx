"""
TradePast MT5 bridge — historical M1 candles + live ticks + symbol switching.

Requirements:
  pip install MetaTrader5 websockets

Run this while the Exness MT5 terminal is open and logged in:
  python mt5_server.py

WebSocket:
  ws://127.0.0.1:8765

The bridge returns all M1 bars currently available through the MT5 terminal,
up to MAX_HISTORY_BARS. The terminal's "Max bars in chart" setting and broker
history availability still determine the actual number returned.
"""
import asyncio
import json
import logging
import os
from datetime import datetime, timezone

import MetaTrader5 as mt5
import websockets

HOST = "127.0.0.1"
PORT = 8765
DEFAULT_SYMBOL = os.environ.get("MT5_SYMBOL", "EURUSDz")
MAX_HISTORY_BARS = int(os.environ.get("MT5_MAX_HISTORY_BARS", "500000"))
CHUNK_SIZE = 1000
TICK_INTERVAL = 0.25

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
TIMEFRAME_M1 = mt5.TIMEFRAME_M1 if hasattr(mt5, "TIMEFRAME_M1") else 1


def visible_symbols():
    items = mt5.symbols_get() or ()
    visible = [item.name for item in items if getattr(item, "visible", False)]
    if DEFAULT_SYMBOL not in visible and mt5.symbol_info(DEFAULT_SYMBOL):
        visible.insert(0, DEFAULT_SYMBOL)
    return visible or [DEFAULT_SYMBOL]


def candle_dict(row):
    return {
        "time": int(row["time"]),
        "open": float(row["open"]),
        "high": float(row["high"]),
        "low": float(row["low"]),
        "close": float(row["close"]),
        "volume": int(row["tick_volume"]),
    }


async def send_json(ws, lock, payload):
    async with lock:
        await ws.send(json.dumps(payload, separators=(",", ":")))


async def send_history(ws, lock, symbol):
    if not mt5.symbol_select(symbol, True):
        await send_json(ws, lock, {
            "type": "error", "message": f"MT5 could not select symbol {symbol}",
            "symbol": symbol,
        })
        return

    rates = mt5.copy_rates_from_pos(symbol, mt5.TIMEFRAME_M1, 0, MAX_HISTORY_BARS)
    if rates is None:
        await send_json(ws, lock, {
            "type": "error", "message": f"MT5 history request failed for {symbol}: {mt5.last_error()}",
            "symbol": symbol,
        })
        return

    total = len(rates)
    await send_json(ws, lock, {
        "type": "history_start", "symbol": symbol, "timeframe": "M1", "total": total,
    })

    # MT5 returns rates oldest-to-newest. Send bounded chunks to keep each
    # WebSocket message small enough for browser clients.
    for start in range(0, total, CHUNK_SIZE):
        chunk = [candle_dict(row) for row in rates[start:start + CHUNK_SIZE]]
        await send_json(ws, lock, {
            "type": "history_chunk", "symbol": symbol, "candles": chunk,
            "loaded": min(start + len(chunk), total), "total": total,
        })
        await asyncio.sleep(0)

    await send_json(ws, lock, {
        "type": "history_end", "symbol": symbol, "timeframe": "M1", "total": total,
        "first_time": int(rates[0]["time"]) if total else None,
        "last_time": int(rates[-1]["time"]) if total else None,
    })
    logging.info("Sent %s M1 candles for %s", total, symbol)


async def tick_loop(ws, lock, state):
    while True:
        symbol = state["symbol"]
        tick = mt5.symbol_info_tick(symbol)
        if tick:
            await send_json(ws, lock, {
                "type": "tick",
                "symbol": symbol,
                "bid": float(tick.bid),
                "ask": float(tick.ask),
                "spread": float(tick.ask - tick.bid),
                "time_msc": int(tick.time_msc),
                "time_utc": datetime.fromtimestamp(tick.time, timezone.utc).isoformat(),
            })
        await asyncio.sleep(TICK_INTERVAL)


async def handler(ws, path=None):
    state = {"symbol": DEFAULT_SYMBOL}
    lock = asyncio.Lock()
    try:
        await send_json(ws, lock, {
            "type": "symbols", "symbols": visible_symbols(), "selected": state["symbol"],
        })
        ticker = asyncio.create_task(tick_loop(ws, lock, state))
        try:
            async for message in ws:
                try:
                    command = json.loads(message)
                except (TypeError, json.JSONDecodeError):
                    continue

                action = command.get("action") or command.get("type")
                if action in ("history", "select_symbol"):
                    symbol = str(command.get("symbol") or state["symbol"]).strip()
                    if not symbol or len(symbol) > 64:
                        continue
                    state["symbol"] = symbol
                    if action == "select_symbol":
                        await send_json(ws, lock, {
                            "type": "symbol_selected", "symbol": symbol,
                        })
                    await send_history(ws, lock, symbol)
        finally:
            ticker.cancel()
            try:
                await ticker
            except asyncio.CancelledError:
                pass
    except websockets.ConnectionClosed:
        pass


async def main():
    if not mt5.initialize():
        raise RuntimeError(f"MT5 initialize failed: {mt5.last_error()}")
    info = mt5.terminal_info()
    account = mt5.account_info()
    logging.info("Connected to MT5 terminal: %s", getattr(info, "name", "MT5"))
    if account:
        logging.info("Account server: %s | login: %s", account.server, account.login)
    if not mt5.symbol_select(DEFAULT_SYMBOL, True):
        logging.warning("Default symbol %s not selected yet; select it in Market Watch.", DEFAULT_SYMBOL)

    try:
        async with websockets.serve(
            handler, HOST, PORT, ping_interval=20, ping_timeout=20, max_size=2**22
        ):
            logging.info("TradePast MT5 bridge listening at ws://%s:%s", HOST, PORT)
            await asyncio.Future()
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        logging.info("Bridge stopped.")
