# Stremio Add-on Suite

[![Copies of Mycelium used in Stremio this week](https://mycelium.myceliation.workers.dev/usage.svg)](https://mycelium.myceliation.workers.dev/configure)

This repository holds two things:

- **Mycelium**, a hosted Stremio add-on that needs no download. Set it up at
  **https://mycelium.myceliation.workers.dev/configure**. It has about 6,000 microgenres sorted
  into families, authors, holidays, adaptations, streaming services, and your own lists. The code
  is in [`worker/`](worker/).
- **The self-hosted suite**, described below, which runs on your own computer.

**Mycelium Subtitles** is a separate, optional add-on. It is off until you turn it on in Mycelium's
settings ([details](worker/README.md#mycelium-subtitles-optional-separate-add-on)).

## The self-hosted suite

A self-hosted [Stremio](https://www.stremio.com/) add-on + companion web app for
running your **own** film/series library as native Stremio catalogs, with
per-profile catalogs, TMDB metadata, Letterboxd/IMDb import, ratings, torrent
stream resolution, and optional qBittorrent hand-off.

This part runs locally on your machine. It has no hosted copy: you run your own.

> **Legal note.** The stream resolver queries public torrent indexers. What you
> download and stream is your responsibility and subject to the law where you
> live. This project ships the *code*; it hosts nothing and indexes nothing.
> Run it as a personal, self-hosted tool.


> **More about Mycelium, the hosted version**
> - [How to use Mycelium](https://mycelium.myceliation.workers.dev/guide): short steps for updating, rating,
>   making microgenres, and moving a diary to and from Letterboxd or Trakt.
> - [`worker/`](worker/): **Mycelium** and **Watch History**, two hosted Stremio add-ons (Cloudflare Workers + D1,
>   free tier, no sign-in) with everything this suite does except torrent streams: Library, Watched, shelves,
>   named lists, the list importer, ratings, combinable sort/filter dropdowns, streaming-service and discovery rows.
> - `mycelium.pyw` (also the 🍄 button in the launcher) walks through it in order: put online, make your copy,
>   add to Stremio, sync Stremio's history, check / stress-test, copy this suite's library across
>   (`migrate_to_mycelium.py`), publish. The self-hosted suite keeps working either way.
> - [`enhanced/`](enhanced/): plugin and themes for Stremio Enhanced, Stremio Community v5 and
>   web.stremio.com: shelf buttons, the genre mixer and local watch history inside Stremio's own screens.
> - [`upstream-fixes/`](upstream-fixes/): patches for bugs found in Stremio's own code.

---

## What's in the box

- **Add-on server** (FastAPI, port `7000`): serves per-profile Stremio
  manifests, catalogs, metadata, and streams.
- **Companion web app** (Flask, port `7001`): manage your library, import
  lists, set ratings, configure profiles, sync to Stremio.
- **Browser extension**: send a film to your library from any web page.
- **SQLite** storage, with no external database to set up.

### Features

- **Multi-profile** via unique add-on URLs (`/<uuid>/manifest.json`).
- **Custom catalogs**: Watchlist, Watch History, My Ratings, plus
  Search-by-Director and Search-by-Actor.
- **TMDB** posters/metadata (optional: works in stub mode without a key).
- **Imports**: Letterboxd CSV, IMDb CSV, paste-a-list, and URL scraping.
- **Torrent stream resolution** from public indexers, with optional
  **qBittorrent** Web-UI hand-off.
- **Library sync** into Stremio's native Library tab.
- **Watch history** read straight from the Stremio desktop app's own local
  storage (no Trakt, no extra account): finished / in progress / opened,
  hours watched, rewatch counts, filters by genre, decade, language, shelf.
- **Shelves**: Loved, Waiting for release, Rewatch, Dropped, Ignore, Blacklist.
  Loved / Waiting / Rewatch also appear as catalogs inside Stremio.
- **Torrents tab**: search all indexers at once and send to qBittorrent, plus
  a live qBittorrent transfer list (needs qBittorrent's Web UI turned on).

### Stream sources

Coverage comes from *indexers*, not trackers. The add-on queries YTS, The
Pirate Bay, Nyaa, your local **Jackett** (or Prowlarr) if you run one, and can
merge in other Stremio stream add-ons such as Torrentio
(`UPSTREAM_STREAM_ADDONS`). Results are de-duplicated by info-hash and
re-ranked by quality and seed health. Every stream also carries a short list
of healthy public trackers (plus DHT) so Stremio finds peers faster.

---

## Requirements

- Python 3.10+
- [Stremio](https://www.stremio.com/) (desktop, for local streaming + Library sync)
- *(optional)* qBittorrent with the Web UI enabled
- *(optional)* a free [TMDB API key](https://developer.themoviedb.org/) for metadata

## Setup

```bash
git clone https://github.com/myceliation/stremio-addon.git
cd stremio-addon
pip install -r requirements.txt

# configure
cp .env.example .env      # then edit .env and add your TMDB key (optional)
```

## Running

**Windows (easiest):** double-click `start_servers.vbs` (silent) or
`start_servers.bat` (with a console). `stop_servers.bat` stops both.

**Any platform (manual):**
```bash
python run_addon.py       # add-on      -> http://localhost:7000
python run_companion.py   # companion   -> http://localhost:7001
```

Then open the companion at **http://localhost:7001** to build your library.

## Installing the add-on into Stremio

1. First run auto-generates your profile UUID. Find your manifest URL in the
   companion under **Settings**, or open `http://localhost:7000/manifest.json`.
2. In Stremio: **Add-ons → Add add-on from URL** and paste:
   ```
   http://localhost:7000/<your-uuid>/manifest.json
   ```
3. Your catalogs appear on the Stremio home screen.

To reach it from other devices on your LAN, set `ADDON_PUBLIC_URL` in `.env`
to your machine's IP (e.g. `http://192.168.1.50:7000`).

## Configuration

All settings live in `config.py` and can be overridden by environment variables
(or `.env`). See `.env.example` for the full list. Nothing sensitive is
committed: `.env`, your library data, and the runtime database are gitignored.

## Subtitles that match the dub (optional tool)

This is a separate tool with its own install. Nothing else here needs it.

Most subtitle files in a language are translated from the original script, separately from that
language's dub, so they say the same thing in other words. `tools/dubtitles.py` writes subtitles
from the dubbed audio itself, so the words match what you hear. It runs on your own PC, and the
film never leaves it.

1. In the Mycelium window, choose **🎙 Subtitles from the dub…**, pick the film file (it must
   have the dubbed audio track) and the language.
2. Whisper (free speech recognition, through `faster-whisper`) writes down what is said, with
   the time of every word. Lines are split at pauses and kept to two lines of about 42
   characters.
3. Parts in another language, such as songs left in English, are filled from the film's own
   text subtitle in that language, retimed to the film with Mycelium's sync engine. Picture
   subtitles (most Blu-rays) can't be used for this.
4. DeepSeek fixes misheard names and spelling. A line it changes by more than a few words is
   kept as heard.

The result goes to `data/dubtitles/`. Drag the `.srt` onto Stremio's player. A 100-minute film
takes very roughly half an hour to an hour on a GTX 1650-class graphics card.

```
python -m venv .venv
.venv\Scripts\python -m pip install faster-whisper onnxruntime nvidia-cublas-cu12 nvidia-cudnn-cu12==9.*
.venv\Scripts\python tools/dubtitles.py "film.mkv" --lang fr --names "Wonka,Charlie,Oompa Loompa"
```

## Troubleshooting

See [`commands.txt`](commands.txt) for a full command/diagnostics reference
(ports, sync, database queries, common fixes).

## License

[Viral Public License (VPL)](https://viralpubliclicense.org/): copyleft, “all rights reversed.” See [`LICENSE`](LICENSE).
