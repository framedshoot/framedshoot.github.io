#!/usr/bin/env python3
"""Build city/analytics.json for the public analysis panel.

Usage:
    python3 build_analytics.py numbers.json > analytics.json
    python3 build_analytics.py --template        # a numbers file to fill in

Input: one numbers file, written by the desk that reads YouTube Studio.
Output: analytics.json on stdout, in the shape city/panels.js already reads.

The numbers file
----------------
    {
      "captured_at": "2026-12-27T09:41:59+05:45",   required, ISO 8601 + offset
      "channels": [
        {
          "id": "UCltXBvNqTCVOa7ZjSQk8PoA",          required, verified channel id
          "name": "ZippyCast",                       optional, must match the id
          "videos": [
            {
              "id": "dQw4w9WgXcQ",                   required, case-sensitive
              "title": "exact title as on the channel",
              "published_at": "2026-12-27T06:12:00+05:45",   or just "2026-12-27"
              "views": 16,                           or "16", "1,234", "1.2K",
              "likes": "missing",                    or a count
              "comments": 0,                         or a count
              "captured_at": "...",                  optional, default top-level
              "visibility": "public",                optional, public/unlisted
              "traffic_sources": [                   optional
                {"source": "Browse features", "views": 10},
                {"source": "Shorts feed", "share": "62%"}
              ],
              "avg_view_duration_seconds": 18.4,     optional
              "views_60min": [                       optional, the early shape
                {"at": "2026-12-27T07:12:00+05:45", "views": 4}
              ]
            }
          ]
        }
      ]
    }

A count is a whole number, a digit string, a rounded Studio label ("1.2K",
"3M"), or one of the words missing / unavailable / not enough data / n/a / -.
Nothing else is accepted: the generator refuses a value it cannot read rather
than turning it into a zero.

published_at may be a bare date (YYYY-MM-DD) when that is all Studio shows, and
that is the usual case: the per-video view carries a publish date, not a time.
The date is published as it stands and no timestamp is invented for it. A full
timestamp with an offset is used when the desk has one, and then it is kept as
published_at evidence on the row. captured_at is always a full timestamp with an
offset: a read really does have a time, and that is the age the panel prints.

The rule this file exists to keep
---------------------------------
Unavailable stays missing, never zero. Studio says "Not enough data" for hours
on a new film. Written as 0 that reads as a dead video. So a count that was not
measured is emitted as the string "missing" with no number behind it, and a
measured zero is emitted as "0" with the number 0. The page prints the first as
unavailable and the second as 0.

Output shape
------------
The keys city/panels.js reads come first and in the committed order, with the
committed types: every count is a string ("16", "missing") because the page
prints the string and tests it for exactness, and views_n is the number the page
does arithmetic with, null when the count was not measured.

    {"generated_at": ..., "channels": [{"name", "views_n", "videos": [
        {"title", "published", "views", "likes", "comments", "views_n"}]}]}

Evidence the committed file never carried is appended after those keys, so a
diff against the old file is purely additive: channel "id"; per video "id",
"visibility" when the numbers file gave it (public or unlisted, lowercased and
never upgraded), "captured_at" (the age of that row's numbers), "published_at"
when the numbers file gave a full timestamp rather than a date, and
traffic_sources / avg_view_duration_seconds / views_60min when the numbers file
gave them. The page ignores keys it does not read, so the panel renders either
way.

Serialisation matches tools/build_state.py: one-space indent, UTF-8, key order
as built, trailing newline. json.dumps(..., indent=1, ensure_ascii=False) on the
committed analytics.json reproduces it byte for byte.
"""

import json
import re
import sys
from datetime import datetime, timedelta, timezone

NPT = timezone(timedelta(hours=5, minutes=45))

# The two verified channel ids, in the order the feed publishes them.
# id -> name. A numbers file naming a different channel is refused, and a name
# that disagrees with the id is refused too: the id is the identity, the name is
# only a label.
CHANNELS = {
    "UCltXBvNqTCVOa7ZjSQk8PoA": "ZippyCast",
    "UCPul7AEEHCSn3Mc-TGggAxg": "The Deep_Index Docs",
}
CHANNEL_ORDER = ["UCltXBvNqTCVOa7ZjSQk8PoA", "UCPul7AEEHCSn3Mc-TGggAxg"]

MISSING = "missing"

# What Studio and a hurried desk write when there is no number.
SENTINELS = {
    "", "-", "--", "\u2013", "\u2014", "n/a", "na", "none", "null", "nil",
    "missing", "unavailable", "not available", "not enough data",
    "not enough data yet", "no data",
}

CHANNEL_ID = re.compile(r"^UC[A-Za-z0-9_-]{22}$")
VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
DIGITS = re.compile(r"^\d{1,3}(?:,\d{3})+$|^\d+$")
DATE_ONLY = re.compile(r"^\d{4}-\d{2}-\d{2}$")
ROUNDED = re.compile(r"^(\d+(?:[.,]\d+)?)\s*([KMBkmb])$")
MULT = {"k": 1000, "m": 1000000, "b": 1000000000}

TOP_KEYS = {"captured_at", "generated_at", "capture_complete_at", "notes",
            "channels"}
CHANNEL_KEYS = {"id", "channel_id", "name", "source_url", "videos"}
VIDEO_KEYS = {
    "id", "video_id", "title", "published_at", "published", "views", "views_n",
    "likes", "comments", "captured_at", "visibility", "channel", "source_url",
    "traffic_sources", "avg_view_duration_seconds", "views_60min",
}
# a Studio channel URL names the channel the desk read; the id in it is the same
# id the feed keys on, so it can stand in for a missing id field
CHANNEL_URL_ID = re.compile(r"/channel/(UC[A-Za-z0-9_-]{22})")

MAX_ERRORS = 25


class Bad(Exception):
    """A numbers file that cannot be published as it stands."""


def fail(errors, message):
    errors.append(message)
    if len(errors) >= MAX_ERRORS:
        raise Bad("\n".join(errors) + "\n... stopping after %d problems" % MAX_ERRORS)


def load(path):
    with open(path, "r", encoding="utf-8") as fh:
        try:
            return json.load(fh)
        except ValueError as exc:
            raise Bad("%s is not valid JSON: %s" % (path, exc))


def parse_ts(raw, where, errors, hint=""):
    """An ISO 8601 timestamp that carries its own UTC offset, or a refusal.

    A timestamp without an offset is not a time: it is a wall clock that could
    mean any of 24 instants, and the age printed beside the numbers would be a
    guess.
    """
    if not isinstance(raw, str):
        fail(errors, "%s: expected an ISO 8601 timestamp, got %r" % (where, raw))
        return None
    s = raw.strip()
    if s.endswith("Z") or s.endswith("z"):
        s = s[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(s)
    except ValueError:
        fail(errors, "%s: %r is neither a date (YYYY-MM-DD) nor an ISO 8601 "
                     "timestamp%s" % (where, raw, hint))
        return None
    if dt.tzinfo is None:
        fail(errors, "%s: %r carries no UTC offset, so the instant it names is "
                     "ambiguous%s" % (where, raw, hint))
        return None
    return dt


def parse_published(raw, where, errors):
    """(the date the channel shows, the exact timestamp if one was given).

    Studio's per-video view shows a publish date, not a time, and the panel
    groups by that date. A bare YYYY-MM-DD is therefore read as the date the
    channel shows; it is never widened to a midnight, because that would be a
    time nobody read. A full timestamp is kept as evidence when the desk has
    one.
    """
    if isinstance(raw, str):
        s = raw.strip()
        if DATE_ONLY.match(s):
            try:
                return datetime.strptime(s, "%Y-%m-%d").date(), None
            except ValueError:
                fail(errors, "%s: %r is not a real calendar date" % (where, raw))
                return None, None
    dt = parse_ts(raw, where, errors,
                  "; give the date as YYYY-MM-DD if that is all Studio shows, "
                  "or add the UTC offset")
    if dt is None:
        return None, None
    return dt.date(), dt


def iso(dt):
    return dt.isoformat(timespec="seconds")


def norm_count(raw, where, errors):
    """(what the page prints, the number behind it). Never invents a zero."""
    if raw is None:
        return MISSING, None
    if isinstance(raw, bool):
        fail(errors, "%s: %r is a boolean, not a count" % (where, raw))
        return None, None
    if isinstance(raw, int):
        if raw < 0:
            fail(errors, "%s: %d is negative; a count cannot be" % (where, raw))
            return None, None
        return str(raw), raw
    if isinstance(raw, float):
        if not raw.is_integer():
            fail(errors, "%s: %r is not a whole number, and Studio does not show "
                         "fractional views" % (where, raw))
            return None, None
        if raw < 0:
            fail(errors, "%s: %r is negative; a count cannot be" % (where, raw))
            return None, None
        n = int(raw)
        return str(n), n
    if isinstance(raw, str):
        s = raw.strip()
        if s.lower() in SENTINELS:
            return MISSING, None
        if DIGITS.match(s):
            # "1,318" is how Studio shows it; the page needs bare digits to do
            # arithmetic, so the commas come off here and only here.
            n = int(s.replace(",", ""))
            return str(n), n
        m = ROUNDED.match(s)
        if m:
            value = float(m.group(1).replace(",", "."))
            n = int(round(value * MULT[m.group(2).lower()]))
            # the label is kept as written; the page marks a total built from a
            # rounded label with "≈" because it is not an exact count
            return s, n
        fail(errors, "%s: cannot read %r as a count (give a whole number, a "
                     "rounded label like 1.2K, or \"missing\")" % (where, raw))
        return None, None
    fail(errors, "%s: expected a number or a string, got %s"
                 % (where, type(raw).__name__))
    return None, None


def norm_share(raw, where, errors):
    if isinstance(raw, str):
        s = raw.strip()
        if s.endswith("%"):
            try:
                return float(s[:-1]) / 100.0
            except ValueError:
                pass
        elif s.lower() in SENTINELS:
            return None
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        fail(errors, "%s: expected a share between 0 and 1 or a percentage, got %r"
                     % (where, raw))
        return None
    if raw < 0 or raw > 1.0001:
        fail(errors, "%s: share %r is outside 0 to 1" % (where, raw))
        return None
    return float(raw)


def norm_title(raw, where, errors):
    if not isinstance(raw, str):
        fail(errors, "%s: expected the exact title as a string, got %s"
                     % (where, type(raw).__name__))
        return None
    if "\n" in raw or "\r" in raw:
        fail(errors, "%s: the title spans more than one line" % where)
        return None
    # kept exactly as given: it is what the channel shows, and the page strips
    # emoji for display only, never the feed
    return raw


def video_id_of(v, where, errors):
    raw = v.get("id", v.get("video_id"))
    if raw is None:
        fail(errors, "%s: no video id. Every row is keyed on its YouTube id, and "
                     "an id is the only thing that survives a title edit" % where)
        return None
    if not isinstance(raw, str):
        fail(errors, "%s: the video id must be a string, got %s"
                     % (where, type(raw).__name__))
        return None
    if not VIDEO_ID.match(raw):
        fail(errors, "%s: %r is not a YouTube video id. An id is exactly 11 "
                     "characters of A-Z, a-z, 0-9, - and _, and it is case-"
                     "sensitive: a lowercased id is a different string and "
                     "oEmbed answers 400 for it" % (where, raw))
        return None
    return raw


def channel_id_of(ch, where, errors):
    raw = ch.get("id", ch.get("channel_id"))
    url = ch.get("source_url")
    from_url = None
    if url is not None:
        m = CHANNEL_URL_ID.search(url) if isinstance(url, str) else None
        if m is None:
            fail(errors, "%s: source_url %r does not name a channel" % (where, url))
            return None
        from_url = m.group(1)
    if raw is not None and from_url is not None and raw != from_url:
        fail(errors, "%s: the id %s and the source_url's %s disagree; one of them "
                     "is the wrong channel" % (where, raw, from_url))
        return None
    if raw is None:
        raw = from_url
    if raw is None:
        fail(errors, "%s: no channel id, and no source_url to read one from" % where)
        return None
    if not isinstance(raw, str) or not CHANNEL_ID.match(raw):
        fail(errors, "%s: %r is not a YouTube channel id (UC and 22 more "
                     "characters)" % (where, raw))
        return None
    if raw not in CHANNELS:
        fail(errors, "%s: %s is not one of the two verified channels (%s)"
                     % (where, raw, ", ".join(sorted(CHANNELS))))
        return None
    return raw


def check_identity(numbers, errors):
    """Pass one: identity, before any number is read.

    A feed keyed on the wrong id is wrong everywhere at once, so this runs first
    and on its own: no number is examined until every channel and video is
    identified and unique.
    """
    channels = numbers.get("channels")
    if not isinstance(channels, list) or not channels:
        fail(errors, "channels: expected a non-empty list")
        return []
    seen_channels = {}
    seen_videos = {}
    folded = {}
    plan = []
    for ci, ch in enumerate(channels):
        where = "channels[%d]" % ci
        if not isinstance(ch, dict):
            fail(errors, "%s: expected an object" % where)
            continue
        extra = set(ch) - CHANNEL_KEYS
        if extra:
            fail(errors, "%s: unknown key(s) %s. A key the generator does not "
                         "read is a number that would silently not be published"
                         % (where, ", ".join(sorted(extra))))
        cid = channel_id_of(ch, where, errors)
        if cid is None:
            continue
        where = "channels[%d] %s" % (ci, cid)
        if cid in seen_channels:
            fail(errors, "%s: this channel is in the file twice" % where)
            continue
        seen_channels[cid] = ci
        name = ch.get("name")
        if name is not None and name != CHANNELS[cid]:
            fail(errors, "%s: the file calls this channel %r, but %s is %r"
                         % (where, name, cid, CHANNELS[cid]))
        videos = ch.get("videos")
        if videos is None:
            videos = []
        if not isinstance(videos, list):
            fail(errors, "%s: videos must be a list" % where)
            continue
        rows = []
        for vi, v in enumerate(videos):
            vwhere = "%s videos[%d]" % (where, vi)
            if not isinstance(v, dict):
                fail(errors, "%s: expected an object" % vwhere)
                continue
            extra = set(v) - VIDEO_KEYS
            if extra:
                fail(errors, "%s: unknown key(s) %s. A key the generator does "
                             "not read is a number that would silently not be "
                             "published" % (vwhere, ", ".join(sorted(extra))))
            label = v.get("channel")
            if label is not None and label != CHANNELS[cid]:
                fail(errors, "%s: the row says it belongs to %r, but it sits under "
                             "%s (%s)" % (vwhere, label, CHANNELS[cid], cid))
            vid = video_id_of(v, vwhere, errors)
            if vid is None:
                continue
            vwhere = "%s videos[%d] %s" % (where, vi, vid)
            if vid in seen_videos:
                fail(errors, "%s: this video is already in the file at %s"
                             % (vwhere, seen_videos[vid]))
                continue
            # A case-folded twin is the exact mistake this feed was built to
            # stop: one id typed twice, one of them lowercased, and a public film
            # recorded as unpublished. Two ids that differ only by case are the
            # same id with a typo, so they are refused together.
            twin = folded.get(vid.lower())
            if twin and twin[0] != vid:
                fail(errors, "%s: %r and the id at %s differ only by case. YouTube "
                             "ids are case-sensitive, so one of these is a typo"
                             % (vwhere, vid, twin[1]))
                continue
            seen_videos[vid] = vwhere
            folded[vid.lower()] = (vid, vwhere)
            rows.append((vid, v, vwhere))
        plan.append((cid, rows))
    return plan


def build(numbers, errors, carried=None):
    plan = check_identity(numbers, errors)
    if errors:
        return None
    given = [cid for cid, _ in plan]
    for cid in CHANNEL_ORDER:
        if cid not in given:
            fail(errors, "channels: %s (%s) is missing. Publishing one channel "
                         "without the other would show it as having no films, "
                         "which is a claim nobody measured" % (CHANNELS[cid], cid))
    for cid, rows in plan:
        if not rows:
            fail(errors, "channels %s (%s): no videos. An empty channel reads on "
                         "the panel as \"no films\", which is a claim nobody "
                         "measured; if the channel really has no public films "
                         "that is a change to the feed, not a row to guess at"
                         % (CHANNELS[cid], cid))
    if errors:
        return None

    raw_generated = numbers.get("generated_at")
    raw_captured = numbers.get("captured_at")
    if raw_generated is None and raw_captured is None:
        fail(errors, "the file must say when it was made: give generated_at (or "
                     "captured_at) as an ISO 8601 timestamp with an offset")
        return None
    generated = parse_ts(raw_generated if raw_generated is not None else raw_captured,
                         "generated_at" if raw_generated is not None else "captured_at",
                         errors)
    if generated is None:
        return None
    if raw_generated is not None and raw_captured is not None:
        cap = parse_ts(raw_captured, "captured_at", errors)
        if cap is not None and cap > generated:
            fail(errors, "captured_at %s is after generated_at %s; a file cannot "
                         "be made before its numbers were read"
                         % (iso(cap), iso(generated)))
    completed = None
    if numbers.get("capture_complete_at") is not None:
        completed = parse_ts(numbers["capture_complete_at"], "capture_complete_at",
                             errors)
        if completed is not None and completed > generated:
            fail(errors, "capture_complete_at %s is after generated_at %s"
                         % (iso(completed), iso(generated)))
    notes = numbers.get("notes")
    if notes is not None and (not isinstance(notes, list)
                              or not all(isinstance(n, str) for n in notes)):
        fail(errors, "notes: expected a list of strings")
    captured = generated
    extra = set(numbers) - TOP_KEYS
    if extra:
        fail(errors, "unknown top-level key(s) %s" % ", ".join(sorted(extra)))
        return None
    now = datetime.now(timezone.utc)
    if captured > now + timedelta(minutes=5):
        fail(errors, "captured_at %s is in the future, so the age beside every "
                     "number would be negative" % iso(captured))
        return None
    if captured < now - timedelta(hours=12):
        sys.stderr.write("build_analytics: note: captured_at is %s, more than 12 "
                         "hours old; the panel will show that age\n"
                         % iso(captured))

    by_channel = {}
    for cid, rows in plan:
        by_channel[cid] = rows

    out_channels = []
    carried_ids = []
    for cid in CHANNEL_ORDER:
        rows = by_channel.get(cid, [])
        videos = []
        for vid, v, where in rows:
            title = norm_title(v.get("title"), where + " title", errors)
            if title is not None and not title.strip():
                # A blank in today's read is a failure of today's read, not
                # evidence the film has no name. A title already established
                # stands until a read replaces it, so it is carried forward;
                # nothing else on the row is.
                earlier = (carried or {}).get(vid)
                if earlier:
                    title = earlier
                    carried_ids.append(vid)
                else:
                    fail(errors, "%s: the title is blank and there is no earlier "
                                 "title to carry forward for %s" % (where, vid))
                    title = None
            raw_pub = v.get("published_at", v.get("published"))
            pub, pub_at = parse_published(raw_pub, where + " published_at", errors)
            if pub is not None:
                if pub_at is not None:
                    if pub_at > captured:
                        fail(errors, "%s: published_at %s is after captured_at %s"
                                     % (where, iso(pub_at), iso(captured)))
                        pub = None
                    elif pub_at > now + timedelta(minutes=5):
                        fail(errors, "%s: published_at %s is in the future"
                                     % (where, iso(pub_at)))
                        pub = None
                elif pub > captured.date():
                    fail(errors, "%s: the publish date %s is after the capture "
                                 "date %s" % (where, pub.isoformat(),
                                              captured.date().isoformat()))
                    pub = None
            row_cap = captured
            if v.get("captured_at") is not None:
                row_cap = parse_ts(v["captured_at"], where + " captured_at", errors)
                if row_cap is not None and pub is not None:
                    if pub_at is not None and row_cap < pub_at:
                        fail(errors, "%s: captured_at %s is before the film was "
                                     "published %s" % (where, iso(row_cap),
                                                        iso(pub_at)))
                    elif pub_at is None and row_cap.date() < pub:
                        fail(errors, "%s: captured_at %s is before the film's "
                                     "publish date %s" % (where, iso(row_cap),
                                                           pub.isoformat()))
            visibility = None
            raw_visibility = v.get("visibility")
            if raw_visibility is not None:
                if isinstance(raw_visibility, str) and raw_visibility.strip().lower() in (
                        "public", "unlisted"):
                    # kept as given, never upgraded: "unlisted" on a panel that
                    # says "as anyone can see them" is a claim that would be wrong
                    visibility = raw_visibility.strip().lower()
                else:
                    fail(errors, "%s: visibility %r cannot be on a public panel; "
                                 "this feed carries films anyone can watch"
                                 % (where, raw_visibility))

            views, views_n = norm_count(v.get("views"), where + " views", errors)
            supplied_n = v.get("views_n")
            if supplied_n is not None:
                if isinstance(supplied_n, bool) or not isinstance(supplied_n, int) \
                        or supplied_n < 0:
                    fail(errors, "%s: views_n %r is not a whole count"
                                 % (where, supplied_n))
                elif views_n is None:
                    fail(errors, "%s: views_n %d is supplied but views is %r, so "
                                 "there is no measured number for it to mirror"
                                 % (where, supplied_n, v.get("views")))
                elif supplied_n != views_n:
                    fail(errors, "%s: views_n %d disagrees with views %r (%d)"
                                 % (where, supplied_n, views, views_n))
            likes, _ = norm_count(v.get("likes"), where + " likes", errors)
            comments, _ = norm_count(v.get("comments"), where + " comments", errors)
            if None in (title, pub, views):
                continue

            entry = {
                "title": title,
                # the date the channel shows: the timestamp's own calendar date
                # when one was given, the bare date otherwise. Never a midnight
                # invented to fill a timestamp field.
                "published": pub.isoformat(),
                "views": views,
                "likes": likes,
                "comments": comments,
                "views_n": views_n,
                # --- evidence the committed file never carried ---
                "id": vid,
            }
            if visibility is not None:
                entry["visibility"] = visibility
            if pub_at is not None:
                entry["published_at"] = iso(pub_at)
            entry["captured_at"] = iso(row_cap or captured)

            sources = v.get("traffic_sources")
            if sources is not None:
                if not isinstance(sources, list):
                    fail(errors, "%s: traffic_sources must be a list" % where)
                else:
                    kept = []
                    total_share = 0.0
                    total_views = 0
                    for si, src in enumerate(sources):
                        swhere = "%s traffic_sources[%d]" % (where, si)
                        if not isinstance(src, dict) or not isinstance(src.get("source"), str) \
                                or not src["source"].strip():
                            fail(errors, "%s: expected {\"source\": name, \"views\" or "
                                         "\"share\": number}" % swhere)
                            continue
                        item = {"source": src["source"]}
                        if src.get("views") is not None:
                            sv, sn = norm_count(src["views"], swhere + " views", errors)
                            if sn is None:
                                fail(errors, "%s: a source row needs a measured view "
                                             "count, not %r" % (swhere, src["views"]))
                                continue
                            item["views"] = sn
                            total_views += sn
                        if src.get("share") is not None:
                            share = norm_share(src["share"], swhere + " share", errors)
                            if share is None:
                                continue
                            item["share"] = round(share, 6)
                            total_share += share
                        extra = set(src) - {"source", "views", "share"}
                        if extra:
                            fail(errors, "%s: unknown key(s) %s"
                                         % (swhere, ", ".join(sorted(extra))))
                        kept.append(item)
                    if total_share > 1.01:
                        fail(errors, "%s: the traffic sources add up to %.1f%%, over "
                                     "100%%" % (where, total_share * 100))
                    if views_n is not None and total_views > views_n:
                        fail(errors, "%s: the traffic sources claim %d views but the "
                                     "film has %d" % (where, total_views, views_n))
                    entry["traffic_sources"] = kept

            avd = v.get("avg_view_duration_seconds")
            if avd is not None:
                if isinstance(avd, bool) or not isinstance(avd, (int, float)) or avd < 0:
                    _, num = norm_count(avd, where + " avg_view_duration_seconds", errors)
                    entry["avg_view_duration_seconds"] = num if num is not None else MISSING
                else:
                    entry["avg_view_duration_seconds"] = round(float(avd), 3)

            buckets = v.get("views_60min")
            if buckets is not None:
                if not isinstance(buckets, list) or not buckets:
                    fail(errors, "%s: views_60min must be a non-empty list" % where)
                else:
                    kept = []
                    last = None
                    total = 0
                    for bi, b in enumerate(buckets):
                        bwhere = "%s views_60min[%d]" % (where, bi)
                        if not isinstance(b, dict):
                            fail(errors, "%s: expected {\"at\": timestamp, \"views\": "
                                         "count}" % bwhere)
                            continue
                        at = parse_ts(b.get("at"), bwhere + " at", errors)
                        bv, bn = norm_count(b.get("views"), bwhere + " views", errors)
                        if at is None or bn is None:
                            continue
                        if last is not None and at <= last:
                            fail(errors, "%s: the buckets must move forward in time"
                                         % bwhere)
                            continue
                        last = at
                        total += bn
                        kept.append({"at": iso(at), "views": bn})
                    if views_n is not None and total > views_n:
                        fail(errors, "%s: the 60-minute buckets add up to %d views, "
                                     "more than the film's %d"
                                     % (where, total, views_n))
                    entry["views_60min"] = kept

            videos.append(entry)

        # newest first, then by id so the row order only changes when a film is
        # added - not every time a view count moves
        videos.sort(key=lambda e: (e["published"], e["id"]), reverse=True)
        known = [e["views_n"] for e in videos if e["views_n"] is not None]
        out_channels.append({
            "name": CHANNELS[cid],
            "views_n": sum(known) if known else None,
            "videos": videos,
            "id": cid,
        })

    if errors:
        return None
    if carried_ids:
        sys.stderr.write("build_analytics: note: carried %d title(s) forward from "
                         "the earlier file: %s\n"
                         % (len(carried_ids), ", ".join(carried_ids)))
    return {"generated_at": iso(captured), "channels": out_channels}


def template():
    return {
        "captured_at": "2026-12-27T09:41:59+05:45",
        "channels": [
            {
                "id": "UCltXBvNqTCVOa7ZjSQk8PoA",
                "videos": [
                    {
                        "id": "FIXTURE0001",
                        "title": "A fixture film, not a real one",
                        "published_at": "2026-12-26T18:00:00+05:45",
                        "views": 12,
                        "likes": "missing",
                        "comments": 0,
                        "traffic_sources": [{"source": "Browse features", "views": 9}],
                        "avg_view_duration_seconds": 21.5,
                        "views_60min": [
                            {"at": "2026-12-26T19:00:00+05:45", "views": 3},
                            {"at": "2026-12-26T20:00:00+05:45", "views": 5},
                        ],
                    }
                ],
            },
            {
                "id": "UCPul7AEEHCSn3Mc-TGggAxg",
                "videos": [
                    {
                        "id": "FIXTURE0002",
                        "title": "A second fixture film, also not real",
                        "published_at": "2026-12-25T09:15:00+05:45",
                        "views": 0,
                        "likes": "missing",
                        "comments": "missing",
                    }
                ],
            },
        ],
    }


def titles_of(feed):
    """id -> title from an analytics.json this tool wrote earlier."""
    out = {}
    for ch in feed.get("channels") or []:
        for v in ch.get("videos") or []:
            if isinstance(v.get("id"), str) and isinstance(v.get("title"), str):
                out[v["id"]] = v["title"]
    return out


def main(argv):
    if len(argv) == 2 and argv[1] in ("--template", "-t"):
        json.dump(template(), sys.stdout, indent=1, ensure_ascii=False)
        sys.stdout.write("\n")
        return 0
    args = list(argv[1:])
    carried = None
    if "--carry-titles-from" in args:
        i = args.index("--carry-titles-from")
        if i + 1 >= len(args):
            sys.stderr.write("build_analytics: --carry-titles-from needs a path\n")
            return 2
        path = args[i + 1]
        del args[i:i + 2]
        try:
            carried = titles_of(load(path))
        except (OSError, Bad) as exc:
            sys.stderr.write("build_analytics: cannot read %s for earlier titles: "
                             "%s\n" % (path, exc))
            return 2
    if len(args) != 1:
        sys.stderr.write(__doc__)
        return 2
    errors = []
    try:
        numbers = load(args[0])
        if not isinstance(numbers, dict):
            raise Bad("%s: expected an object at the top level" % args[0])
        feed = build(numbers, errors, carried)
    except Bad as exc:
        sys.stderr.write("build_analytics: refused\n%s\n" % exc)
        return 1
    if errors:
        sys.stderr.write("build_analytics: refused, %d problem(s)\n%s\n"
                         % (len(errors), "\n".join(errors)))
        return 1
    json.dump(feed, sys.stdout, indent=1, ensure_ascii=False)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
