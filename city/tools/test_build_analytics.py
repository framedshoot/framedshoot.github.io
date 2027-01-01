#!/usr/bin/env python3
"""Round-trip test for tools/build_analytics.py.

    python3 tools/test_build_analytics.py

No network, no Studio, no real numbers: the fixture is made up and says so in
every title. It proves four things.

1. The serialiser matches the committed file. json.dumps(..., indent=1,
   ensure_ascii=False) plus a trailing newline reproduces city/analytics.json
   byte for byte, so a run that changes nothing else cannot churn the file.
2. The page's keys come first, in the committed order, with the committed types.
3. Unavailable stays missing and a measured zero stays zero - and a rounded
   label ("1.2K") is carried as a label with the number it stands for.
4. Every rule refuses a bad file instead of publishing one.
"""

import copy
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
CITY = os.path.dirname(HERE)
TOOL = os.path.join(HERE, "build_analytics.py")
FIXTURE = os.path.join(HERE, "fixtures", "analytics-numbers.fixture.json")
COMMITTED = os.path.join(CITY, "analytics.json")

CHECKS = 0


def ok(name, detail=""):
    global CHECKS
    CHECKS += 1
    print("ok %2d  %s%s" % (CHECKS, name, (" - " + detail) if detail else ""))


def run_file(path):
    p = subprocess.run([sys.executable, TOOL, path], capture_output=True, text=True)
    return p.returncode, p.stdout, p.stderr


def run_obj(obj):
    fd, path = tempfile.mkstemp(suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(obj, fh, ensure_ascii=False)
        return run_file(path)
    finally:
        os.unlink(path)



def run_obj_args(obj, extra):
    fd, path = tempfile.mkstemp(suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(obj, fh, ensure_ascii=False)
        p = subprocess.run([sys.executable, TOOL] + extra + [path],
                           capture_output=True, text=True)
        return p.returncode, p.stdout, p.stderr
    finally:
        os.unlink(path)

def must_refuse(name, obj, needle):
    rc, out, err = run_obj(obj)
    assert rc != 0, "%s: expected a refusal, got a feed:\n%s" % (name, out[:400])
    assert out == "", "%s: refused but still wrote a feed" % name
    assert needle.lower() in err.lower(), \
        "%s: expected %r in the refusal, got:\n%s" % (name, needle, err[:600])
    ok("refuses " + name, needle)


def main():
    fixture = json.load(open(FIXTURE, encoding="utf-8"))
    committed_raw = open(COMMITTED, "rb").read()
    committed = json.loads(committed_raw)

    # 1. the serialiser
    again = (json.dumps(committed, indent=1, ensure_ascii=False) + "\n").encode("utf-8")
    assert again == committed_raw, "the dumper no longer reproduces the committed file"
    ok("dumper reproduces the committed analytics.json byte for byte",
       "%d bytes" % len(committed_raw))

    # 2. the fixture builds
    rc, out, err = run_file(FIXTURE)
    assert rc == 0, "fixture refused:\n%s" % err
    feed = json.loads(out)
    ok("fixture builds", "%d channels" % len(feed["channels"]))

    # 3. the page contract, key by key
    assert list(feed) == ["generated_at", "channels"], list(feed)
    assert feed["generated_at"] == "2026-12-27T09:41:59+05:45", feed["generated_at"]
    for ch in feed["channels"]:
        assert list(ch)[:3] == ["name", "views_n", "videos"], list(ch)
    for ch in feed["channels"]:
        for v in ch["videos"]:
            assert list(v)[:6] == ["title", "published", "views", "likes",
                                   "comments", "views_n"], list(v)
    ok("page keys come first, in the committed order")

    # every key the page reads has the type the committed file uses
    for ch in feed["channels"]:
        assert isinstance(ch["name"], str)
        assert ch["views_n"] is None or isinstance(ch["views_n"], int)
        for v in ch["videos"]:
            for k in ("title", "published", "views", "likes", "comments"):
                assert isinstance(v[k], str), (k, v[k])
            assert v["views_n"] is None or isinstance(v["views_n"], int)
            assert len(v["published"]) == 10 and v["published"][4] == "-"
    ok("types match: counts are strings, views_n is the number, published is a date")

    zippy = [c for c in feed["channels"] if c["name"] == "ZippyCast"][0]
    deep = [c for c in feed["channels"] if c["name"] == "The Deep_Index Docs"][0]
    assert feed["channels"][0] is zippy, "ZippyCast must stay the first channel"

    by_id = {v["id"]: v for c in feed["channels"] for v in c["videos"]}
    assert set(by_id) == {"FIXTURE0001", "FIXTURE0002", "FIXTURE0003", "FIXTURE0004"}
    ok("every row keeps its case-sensitive id")

    # 4. missing is missing, zero is zero
    unmeasured = by_id["FIXTURE0003"]
    assert unmeasured["views"] == "missing" and unmeasured["views_n"] is None
    assert unmeasured["likes"] == "missing"
    assert unmeasured["comments"] == "missing"
    ok("unavailable stays missing, with no number behind it",
       "views/likes/comments all \"missing\", views_n null")

    zero = by_id["FIXTURE0002"]
    assert zero["views"] == "0" and zero["views_n"] == 0
    assert zero["likes"] == "0" and zero["comments"] == "0"
    ok("a measured zero stays a zero", "views 0, likes 0, comments 0")

    # Studio's per-video view shows a publish date, not a time. A bare date is
    # the date the channel shows; it must not be widened to a midnight.
    assert zero["published"] == "2026-12-25", zero["published"]
    assert "published_at" not in zero, zero
    assert "T00:00" not in json.dumps(zero), zero
    ok("a bare publish date is accepted and never becomes a midnight",
       "published 2026-12-25, no published_at key, no invented time")

    # visibility travels as given: public stays public, unlisted is never
    # upgraded, and a row that said nothing says nothing.
    assert by_id["FIXTURE0001"]["visibility"] == "public", by_id["FIXTURE0001"].get("visibility")
    assert zero["visibility"] == "unlisted", zero.get("visibility")
    assert "visibility" not in unmeasured, unmeasured
    ok("visibility is carried as given and never upgraded",
       "public stays public, unlisted stays unlisted, an unstated row states nothing")

    rounded = by_id["FIXTURE0004"]
    assert rounded["views"] == "1.2K" and rounded["views_n"] == 1200
    assert rounded["likes"] == "1318", rounded["likes"]
    ok("a rounded label keeps its label and carries the number",
       "views \"1.2K\" -> 1200, likes \"1,318\" -> \"1318\"")

    assert zippy["views_n"] == 12, zippy["views_n"]
    assert deep["views_n"] == 1200, deep["views_n"]
    ok("channel totals count measured rows only",
       "ZippyCast 12 (12+0), Deep Index 1200 (the missing row adds nothing)")

    dates = [v["published"] for v in deep["videos"]]
    assert dates == sorted(dates, reverse=True), dates
    ok("rows are newest first")

    first = by_id["FIXTURE0001"]
    assert first["captured_at"] == "2026-12-27T09:41:59+05:45"
    assert first["published_at"] == "2026-12-26T18:00:00+05:45", first.get("published_at")
    assert first["avg_view_duration_seconds"] == 21.5
    assert [s["source"] for s in first["traffic_sources"]] == ["Browse features",
                                                               "Shorts feed"]
    assert first["traffic_sources"][1]["share"] == 0.25
    assert [b["views"] for b in first["views_60min"]] == [3, 5]
    assert zippy["id"] == "UCltXBvNqTCVOa7ZjSQk8PoA"
    ok("capture time, traffic sources, average duration and the early shape travel",
       "appended after the page's keys")

    # 5. a second run is byte-identical
    rc2, out2, _ = run_file(FIXTURE)
    assert rc2 == 0 and out2 == out
    ok("a repeat run is byte-identical")

    # 6. the template is a fillable file
    p = subprocess.run([sys.executable, TOOL, "--template"], capture_output=True, text=True)
    assert p.returncode == 0, p.stderr
    rc3, out3, err3 = run_obj(json.loads(p.stdout))
    assert rc3 == 0, "the template does not pass its own generator:\n%s" % err3
    ok("--template emits a numbers file the generator accepts")

    # 7. every rule refuses rather than publishes
    def mut(fn):
        obj = copy.deepcopy(fixture)
        fn(obj)
        return obj

    def zippy_videos(o):
        return [c for c in o["channels"] if c["id"] == "UCltXBvNqTCVOa7ZjSQk8PoA"][0]["videos"]

    must_refuse("an id that differs only by case",
                mut(lambda o: zippy_videos(o).append(dict(zippy_videos(o)[0],
                                                          id="fixture0001"))),
                "differ only by case")
    must_refuse("a short id",
                mut(lambda o: zippy_videos(o)[0].update(id="FIXTURE001")),
                "not a YouTube video id")
    must_refuse("an unverified channel id",
                mut(lambda o: o["channels"][0].update(id="UC0000000000000000000000")),
                "not one of the two verified channels")
    must_refuse("a channel name that disagrees with its id",
                mut(lambda o: o["channels"][0].update(name="Zippy Cast")),
                "the file calls this channel")
    must_refuse("a negative count",
                mut(lambda o: zippy_videos(o)[0].update(views=-1)),
                "negative")
    must_refuse("a fractional count",
                mut(lambda o: zippy_videos(o)[0].update(views=3.5)),
                "whole number")
    must_refuse("a boolean count",
                mut(lambda o: zippy_videos(o)[0].update(views=True)),
                "boolean")
    must_refuse("a count it cannot read",
                mut(lambda o: zippy_videos(o)[0].update(views="12 views")),
                "cannot read")
    must_refuse("no captured_at",
                mut(lambda o: o.pop("captured_at")),
                "ISO 8601")
    must_refuse("a timestamp with no offset",
                mut(lambda o: zippy_videos(o)[0].update(published_at="2026-12-26T18:00:00")),
                "no UTC offset")
    must_refuse("a publish time after the capture time",
                mut(lambda o: zippy_videos(o)[0].update(published_at="2027-01-01T00:00:00+05:45")),
                "after captured_at")
    must_refuse("a publish date after the capture date",
                mut(lambda o: zippy_videos(o)[1].update(published_at="2027-01-01")),
                "after the capture date")
    must_refuse("a date that is not on the calendar",
                mut(lambda o: zippy_videos(o)[1].update(published_at="2026-02-30")),
                "not a real calendar date")
    must_refuse("a publish value that is neither a date nor a timestamp",
                mut(lambda o: zippy_videos(o)[1].update(published_at="Dec 25, 2026")),
                "neither a date")
    must_refuse("an unknown key, which would silently drop a number",
                mut(lambda o: zippy_videos(o)[0].update(view_count=12)),
                "unknown key")
    must_refuse("the same video twice",
                mut(lambda o: zippy_videos(o).append(dict(zippy_videos(o)[0]))),
                "already in the file")
    must_refuse("a channel left out",
                mut(lambda o: o["channels"].pop()),
                "is missing")
    must_refuse("a channel with no films",
                mut(lambda o: o["channels"][1].update(videos=[])),
                "no videos")
    must_refuse("a private film on a public panel",
                mut(lambda o: zippy_videos(o)[0].update(visibility="private")),
                "cannot be on a public panel")
    must_refuse("traffic sources claiming more views than the film has",
                mut(lambda o: zippy_videos(o)[0].update(
                    traffic_sources=[{"source": "Browse features", "views": 99}])),
                "but the film has")


    # 8. the shape the desk actually sends now: no channel id (it is in the
    # source_url), generated_at at the top, capture_complete_at, notes, and rows
    # that carry their own captured_at, a channel label, a source_url and views_n
    modern = {
        "generated_at": "2027-01-01T09:00:22+05:45",
        "capture_complete_at": "2027-01-01T08:58:29+05:45",
        "notes": ["A fixture note that must not reach the feed."],
        "channels": [
            {"name": "The Deep_Index Docs",
             "source_url": "https://studio.youtube.com/channel/UCPul7AEEHCSn3Mc-TGggAxg/videos/upload",
             "videos": [
                 {"channel": "The Deep_Index Docs", "id": "FIXTURE0010",
                  "title": "A modern fixture row", "published": "2026-12-31",
                  "visibility": "Public", "views": "22",
                  "captured_at": "2027-01-01T08:40:23+05:45",
                  "source_url": "https://studio.youtube.com/channel/UCPul7AEEHCSn3Mc-TGggAxg/videos/upload",
                  "views_n": 22}]},
            {"name": "ZippyCast",
             "source_url": "https://studio.youtube.com/channel/UCltXBvNqTCVOa7ZjSQk8PoA/videos/upload",
             "videos": [
                 {"channel": "ZippyCast", "id": "FIXTURE0011",
                  "title": "Another modern fixture row", "published": "2026-12-30",
                  "visibility": "Public", "views": "0",
                  "captured_at": "2027-01-01T08:40:48+05:45",
                  "source_url": "https://studio.youtube.com/channel/UCltXBvNqTCVOa7ZjSQk8PoA/videos/upload",
                  "views_n": 0}]},
        ]}
    rc4, out4, err4 = run_obj(modern)
    assert rc4 == 0, "the desk's current shape was refused:\n%s" % err4
    feed4 = json.loads(out4)
    assert feed4["generated_at"] == "2027-01-01T09:00:22+05:45", feed4["generated_at"]
    assert [c["name"] for c in feed4["channels"]] == ["ZippyCast", "The Deep_Index Docs"], \
        [c["name"] for c in feed4["channels"]]
    zrow = feed4["channels"][0]["videos"][0]
    assert zrow["views"] == "0" and zrow["views_n"] == 0
    assert zrow["visibility"] == "public", zrow["visibility"]
    assert zrow["likes"] == "missing" and zrow["comments"] == "missing"
    assert zrow["captured_at"] == "2027-01-01T08:40:48+05:45"
    assert "source_url" not in json.dumps(feed4) and "notes" not in json.dumps(feed4)
    ok("builds the shape the desk sends now",
       "channel id read from source_url, generated_at taken, notes and source_url dropped, "
       "Public lowercased, likes/comments missing not zero")

    def modern_mut(fn):
        obj = copy.deepcopy(modern)
        fn(obj)
        return obj

    def zrow_of(o):
        return [c for c in o["channels"] if c["name"] == "ZippyCast"][0]["videos"][0]

    must_refuse("a views_n that disagrees with views",
                modern_mut(lambda o: zrow_of(o).update(views_n=7)),
                "disagrees with views")
    must_refuse("a views_n with no measured views behind it",
                modern_mut(lambda o: zrow_of(o).update(views="missing")),
                "no measured number")
    must_refuse("a row filed under the wrong channel",
                modern_mut(lambda o: zrow_of(o).update(channel="The Deep_Index Docs")),
                "the row says it belongs to")
    must_refuse("a source_url naming a channel we do not publish",
                modern_mut(lambda o: o["channels"][1].update(
                    source_url="https://studio.youtube.com/channel/UC0000000000000000000000/videos/upload")),
                "not one of the two verified channels")
    must_refuse("an id that disagrees with its source_url",
                modern_mut(lambda o: o["channels"][1].update(id="UCPul7AEEHCSn3Mc-TGggAxg")),
                "disagree")
    must_refuse("a capture_complete_at after generated_at",
                modern_mut(lambda o: o.update(capture_complete_at="2027-01-01T09:30:00+05:45")),
                "is after generated_at")
    must_refuse("notes that are not a list of strings",
                modern_mut(lambda o: o.update(notes="one note")),
                "notes: expected a list of strings")


    # 9. a blank title in a new read is carried forward from the file the panel
    # already serves - the film keeps its name, and every number stays today's
    earlier = {"generated_at": "2026-12-31T09:26:45+05:45", "channels": [
        {"name": "ZippyCast", "views_n": 1, "id": "UCltXBvNqTCVOa7ZjSQk8PoA", "videos": [
            {"title": "A name the panel already shows", "published": "2026-12-30",
             "views": "999", "likes": "missing", "comments": "3", "views_n": 999,
             "id": "FIXTURE0011", "captured_at": "2026-12-31T09:26:45+05:45"}]},
        {"name": "The Deep_Index Docs", "views_n": 1, "id": "UCPul7AEEHCSn3Mc-TGggAxg",
         "videos": [
            {"title": "Another name the panel shows", "published": "2026-12-31",
             "views": "1", "likes": "missing", "comments": "0", "views_n": 1,
             "id": "FIXTURE0010", "captured_at": "2026-12-31T09:26:45+05:45"}]}]}
    fd, earlier_path = tempfile.mkstemp(suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(earlier, fh)
    try:
        blanked = copy.deepcopy(modern)
        blanked["channels"][1]["videos"][0]["title"] = ""
        rc5, out5, err5 = run_obj_args(blanked, ["--carry-titles-from", earlier_path])
        assert rc5 == 0, "carrying a title was refused:\n%s" % err5
        feed5 = json.loads(out5)
        row5 = feed5["channels"][0]["videos"][0]
        assert row5["title"] == "A name the panel already shows", row5["title"]
        assert row5["views"] == "0" and row5["views_n"] == 0, row5
        assert row5["captured_at"] == "2027-01-01T08:40:48+05:45", row5["captured_at"]
        assert "FIXTURE0011" in err5, err5
        ok("a blank title is carried forward, and only the title",
           "name from the earlier file, views and captured_at from today's read, noted on stderr")

        # a title that is present is never replaced by the earlier one
        kept = copy.deepcopy(modern)
        kept["channels"][1]["videos"][0]["title"] = "Today's own title"
        rc6, out6, _ = run_obj_args(kept, ["--carry-titles-from", earlier_path])
        assert json.loads(out6)["channels"][0]["videos"][0]["title"] == "Today's own title"
        ok("a title today's read does carry is never overwritten by the earlier one")

        # nothing to carry: refuse rather than print Untitled
        unknown = copy.deepcopy(modern)
        unknown["channels"][1]["videos"][0]["id"] = "FIXTURE0099"
        unknown["channels"][1]["videos"][0]["title"] = ""
        rc7, out7, err7 = run_obj_args(unknown, ["--carry-titles-from", earlier_path])
        assert rc7 != 0 and out7 == "", out7
        assert "no earlier title to carry forward" in err7, err7
        ok("refuses a blank title with nothing to carry", "no Untitled invented")

        rc8, out8, err8 = run_obj(blanked)
        assert rc8 != 0 and "no earlier title to carry forward" in err8, err8
        ok("refuses a blank title when no earlier file is given")
    finally:
        os.unlink(earlier_path)

    print("\n%d checks passed." % CHECKS)


if __name__ == "__main__":
    main()
