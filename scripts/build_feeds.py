#!/usr/bin/env python3
"""Builds live.json for JARVIS: recent headlines plus official US economic figures. Standard library only."""
import json
import re
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

UA = {"User-Agent": "Mozilla/5.0 (compatible; JarvisFeeds/1.0)"}


def google(query):
    return ("Google News", f"https://news.google.com/rss/search?q={query}+when:2d&hl=en-US&gl=US&ceid=US:en")


def bbc(path):
    return ("BBC", f"https://feeds.bbci.co.uk/{path}/rss.xml")


def npr(number):
    return ("NPR", f"https://feeds.npr.org/{number}/rss.xml")


NEWS = {
    "top": [bbc("news"), npr(1001)],
    "world": [bbc("news/world"), npr(1004)],
    "us": [bbc("news/world/us_and_canada"), npr(1003)],
    "politics": [npr(1014), ("The Hill", "https://thehill.com/feed/")],
    "business": [bbc("news/business"), npr(1006)],
    "tech": [bbc("news/technology"), ("Ars Technica", "https://feeds.arstechnica.com/arstechnica/index")],
    "science": [bbc("news/science_and_environment"), ("ScienceDaily", "https://www.sciencedaily.com/rss/top/science.xml")],
    "health": [bbc("news/health"), npr(1128)],
    "sports": [("ESPN", "https://www.espn.com/espn/rss/news"), bbc("sport")],
    "freight": [("FreightWaves", "https://www.freightwaves.com/feed"), google("trucking+OR+freight")],
    "crypto": [("CoinDesk", "https://www.coindesk.com/arc/outboundfeeds/rss/")],
    "markets": [("CNBC", "https://www.cnbc.com/id/100003114/device/rss/rss.html"), google("stock+market")],
}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=25) as res:  # noqa: S310 - fixed https list
        return res.read(5_000_000)


def when(text):
    if not text:
        return 0
    try:
        date = parsedate_to_datetime(text)
    except (TypeError, ValueError):
        try:
            date = datetime.fromisoformat(text.replace("Z", "+00:00"))
        except ValueError:
            return 0
    return int(date.timestamp() * 1000)


def parse_rss(xml, source):
    """Items from an RSS or Atom document."""
    items = []
    for node in ET.fromstring(xml).iter():
        if node.tag.split("}")[-1] not in ("item", "entry"):
            continue
        fields, link = {}, ""
        for child in node:
            tag = child.tag.split("}")[-1]
            if tag == "link":
                link = link or (child.text or "").strip() or child.get("href", "")
            else:
                fields.setdefault(tag, (child.text or "").strip())
        title = re.sub(r"\s+", " ", fields.get("title", ""))
        if title and link.startswith(("http://", "https://")):
            items.append({"title": title[:240], "url": link, "source": fields.get("source") or source,
                          "published": when(fields.get("pubDate") or fields.get("published") or fields.get("updated") or fields.get("date"))})
    return items


def category(feeds):
    items, seen = [], set()
    for source, url in feeds:
        try:
            found = parse_rss(get(url), source)
        except Exception as exc:  # noqa: BLE001 - one broken feed must not stop the rest
            print(f"skip {source} {url}: {exc}", file=sys.stderr)
            continue
        for item in found[:15]:
            key = item["title"].lower()[:60]
            if key not in seen:
                seen.add(key)
                items.append(item)
    return sorted(items, key=lambda i: -i["published"])[:20]


def fred(series):
    """[(date, value)] oldest first, from FRED's public CSV download."""
    start = f"{datetime.now(timezone.utc).year - 2}-01-01"
    text = get(f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series}&cosd={start}").decode()
    rows = []
    for line in text.splitlines()[1:]:
        date, _, value = line.partition(",")
        try:
            rows.append((date, float(value)))
        except ValueError:
            pass  # holidays are blank or "."
    return rows


ECON = [("unemployment", "UNRATE", "Unemployment rate", "%"), ("fedfunds", "DFF", "Federal funds rate", "%"),
        ("mortgage", "MORTGAGE30US", "30-year mortgage rate", "%"), ("t10", "DGS10", "10-year Treasury yield", "%"),
        ("t2", "DGS2", "2-year Treasury yield", "%"), ("gas", "GASREGW", "Gasoline, per gallon", "$"),
        ("diesel", "GASDESW", "Diesel, per gallon", "$"), ("oil", "DCOILWTICO", "Crude oil (WTI), per barrel", "$"),
        ("gdp", "A191RL1Q225SBEA", "Real GDP growth, annualized", "%")]
MARKETS = [("S&P 500", "SP500"), ("Dow Jones", "DJIA"), ("Nasdaq", "NASDAQCOM"), ("VIX", "VIXCLS")]


def economy():
    rows, markets = [], []
    try:
        cpi = fred("CPIAUCSL")
        date, value = cpi[-1]
        year_ago = dict(cpi)[f"{int(date[:4]) - 1}{date[4:]}"]
        rows.append({"id": "inflation", "label": "Inflation (CPI, yearly)", "value": round((value / year_ago - 1) * 100, 1), "unit": "%", "date": date})
    except Exception as exc:  # noqa: BLE001
        print(f"skip inflation: {exc}", file=sys.stderr)
    for key, series, label, unit in ECON:
        try:
            date, value = fred(series)[-1]
            rows.append({"id": key, "label": label, "value": round(value, 2), "unit": unit, "date": date})
        except Exception as exc:  # noqa: BLE001
            print(f"skip {series}: {exc}", file=sys.stderr)
    for label, series in MARKETS:
        try:
            (_, before), (date, value) = fred(series)[-2:]
            markets.append({"label": f"{label} (close {date})", "value": round(value, 2), "change": round((value / before - 1) * 100, 2)})
        except Exception as exc:  # noqa: BLE001
            print(f"skip {series}: {exc}", file=sys.stderr)
    return rows, markets


def main(out):
    started = time.time()
    news = {key: category(feeds) for key, feeds in NEWS.items()}
    econ, markets = economy()
    if not any(news.values()) and not econ:
        sys.exit("Nothing could be fetched; keeping the previous file.")
    path = Path(out)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"generated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "news": news, "econ": econ, "markets": markets}), encoding="utf-8")
    print(f"Wrote {path}: {sum(map(len, news.values()))} headlines, {len(econ)} figures, {time.time() - started:.0f}s")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "live.json")
