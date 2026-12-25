"""The 12-week plan as data: writes schedule.json with all the weeks and prints each morning's minutes.

    python3 plan/plan.py schedule.json [calendar.json to write: one entry a day, for a calendar]

Pull-ups and push-ups are a share of the best set, which the app reads from the log on the phone:
the numbers themselves never go in this file. The words (other ways to do an exercise, the info page)
are in words.py.
"""
import json, math, sys, datetime as dt
from words import SWAPS, INFO, NOTES

START = dt.date(2026, 12, 28)
LONG = [3, 4, 5, 4, 6, 7, 8, 9, 0, 10, 6, 13.1]                # 0: no long run that week
RATIO = [2, 2, 3, 3, 4, 4, 5, 5, 5, 5, 5, 5]                 # minutes of running to one of walking
TUE = [8, 9, 7, 6, 6, 7, 6, 7, 5, 7, 5, 4]                   # rounds of that
THU = [("Easy run", 2, 1, 5), ("Easy run", 2, 1, 6), ("Easy run", 3, 1, 5), ("Easy run", 3, 1, 4),
       ("Quick 1, easy 2", 1, 2, 8), ("Quick 1, easy 2", 1, 2, 9), ("Quick 1, easy 2", 1, 2, 10), ("Race effort", 8, 2, 3),
       ("Easy run", 5, 1, 3), ("Race effort", 10, 2, 3), ("Race effort", 10, 2, 2), ("Quick 1, easy 2", 1, 2, 5)]
CUT_ALL, CUT_LEGS = {1, 4, 9, 11}, {8, 10}                   # weeks with one set fewer

# The order of the days: the usual one, and a week's own (which usual day's workout each day holds, None for a rest day).
USUAL = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
ORDER = {1: (None, "mon", "tue", "wed", None, "fri", "sat"),
         2: ("mon", "fri", "tue", "wed", "sat", None, None),
         9: ("mon", "tue", "wed", "thu", "fri", None, None)}

def sets(name, n, reps, rest, log=("weight", "reps"), setup=60, per=40):
    return dict(type="sets", name=name, sets=n, reps=reps, rest=rest, log=list(log), restAfter=setup, _per=per)
def timed(name, secs): return dict(type="timed", name=name, seconds=secs)
def best(name, setup, per=40): return dict(sets(f"{name}, best set", 1, 0, 0, log=("reps",), setup=setup, per=per), max=True)
def part(name, share, n, start, rest, per):
    """Sets at a share of the best set. `reps` is only what shows until there is a best set in the log."""
    return dict(sets(name, n, start, rest, log=("reps",), per=per), share=share, of=f"{name}, best set")
def stretches():
    sides = ["Calf against the wall", "Kneeling hip stretch", "Hamstring with a towel", "Figure four", "Standing quad"]
    each = [f"{n}, {s}" for n in sides for s in ("left", "right")] + ["Chest in a doorway", "Child's pose"]
    return [dict(timed(n, 30), **({"restAfter": 8} if i < len(each) - 1 else {})) for i, n in enumerate(each)]
def circuit(name, rounds, rest, *items):
    return dict(type="circuit", name=name, rounds=rounds, rest=rest, restAfter=60,
                items=[dict(name=n, **({"seconds": v} if u == "s" else {"reps": v})) for n, v, u in items])
def runs(name, work, walk, rounds): return dict(type="intervals", name=name, rounds=rounds, work=work * 60, rest=walk * 60, between="Easy" if "easy 2" in name else "Walk")

def week(w):
    up = 1 if w in CUT_ALL else 0
    legs = 1 if w in CUT_ALL | CUT_LEGS else 0
    test = w in (1, 5, 9)
    r = RATIO[w - 1]
    squat = (3, 8) if w <= 4 else (4, 6)
    mon = [timed("Warm-up", 300),
           sets("Box jumps", 3 - legs, 5, 60, log=(), per=20),
           sets("Back squat", squat[0] - legs, squat[1], 120),
           sets("Romanian deadlift", 3 - legs, 8, 90),
           sets("Leg press", 3 - legs, 12, 75, per=45),
           sets("Calf raises", 3 - legs, 15, 45),
           circuit("Core", 2, 30, ("Side plank, left", 30, "s"), ("Side plank, right", 30, "s"), ("Dead bug", 40, "s")),
           timed("Stretch", 180)]
    wed = [timed("Warm-up", 300)]
    if test: wed += [best("Pull-ups", 120), best("Push-ups", 120, per=60)]
    wed += [sets("Trap bar deadlift", 3 - legs, 5, 120, per=30),
            sets("Bench press", 4 - up, 8, 90),
            part("Pull-ups", .65, (4 - up) - (1 if test else 0), 5, 90, 30),
            sets("Dumbbell shoulder press", 3 - up, 10, 75),
            part("Push-ups", .65, (3 - up) - (1 if test and not up else 0), 15, 60, 40),
            sets("Cable face pull", 3 - up, 15, 45),
            timed("Stretch", 180)]
    fri = [timed("Warm-up", 300),
           part("Pull-ups", .5, 5 - up, 4, 60, 20),
           sets("Dumbbell bench press", 3 - up, 10, 75),
           sets("Barbell row", 3 - up, 8, 90),
           part("Push-ups", .5, 4 - up, 12, 60, 35),
           circuit("Arms and shoulders", 3 - up, 45, ("Cable curl", 12, "r"), ("Cable pushdown", 12, "r"), ("Lateral raise", 15, "r")),
           circuit("Core", 3 - up, 30, ("Hanging knee raise", 10, "r"), ("Plank", 45, "s"), ("Cable chop, each side", 10, "r")),
           timed("Stretch", 180)]
    tue = [timed("Warm-up walk", 300), runs("Easy run", r, 1, TUE[w - 1]), timed("Cool-down walk", 180), timed("Stretch", 300)]
    n, a, b, k = THU[w - 1]
    thu = [timed("Warm-up walk", 300),
           circuit("Agility", 2 if w in CUT_ALL | {12} else 3, 60, ("Side shuffles", 20, "s"), ("Line hops", 20, "s"), ("High knees", 20, "s"), ("Skater jumps", 20, "s"), ("Box step-overs", 20, "s")),
           runs(n, a, b, k), timed("Cool-down walk", 180), timed("Stretch", 180)]
    sat = [timed("Warm-up walk", 300), dict(type="stopwatch", name="Long run", miles=LONG[w-1], log=["distance"]), timed("Stretch", 300)]
    d = dict(mon=("Legs and jumps", mon), tue=("Easy run", tue), wed=("Strength", wed), thu=("Agility and run", thu),
             fri=("Upper body and core", fri), sat=("Long run", sat), sun=("Rest", None))
    if w == 12:
        light = lambda *names: [dict(b, sets=2) if b["type"] == "sets" else b for b in mon + wed + fri if b["name"] in names]
        d["mon"] = ("Light strength", [timed("Warm-up", 300)] + light("Back squat", "Bench press") + [dict(fri[1], sets=3)] + [mon[-2], timed("Stretch", 180)])
        d["wed"] = ("Light upper body", [timed("Warm-up", 300)] + light("Dumbbell shoulder press", "Barbell row", "Cable face pull") + [dict(fri[4], sets=2), timed("Stretch", 180)])
        d["fri"] = ("Rest", None)
        d["sat"] = ("Shake the legs out", [timed("Warm-up walk", 300), timed("Easy jog", 600), timed("Stretch", 300)])
        d["sun"] = ("Half marathon", [timed("Warm-up walk", 300), dict(type="stopwatch", name="Half marathon", miles=13.1, log=["distance"])])
    return {k: d[m] if m else ("Rest", None) for k, m in zip(USUAL, ORDER.get(w, USUAL))}

def before():
    """The days right before the start, in the calendar week before week 1: about half an hour each, with nothing but a
    floor and a backpack, and stopped well short of hard. The runs build up to week 1's first one, which has 8 rounds."""
    run = lambda rounds: ("Easy run", [timed("Warm-up walk", 300), runs("Easy run", 2, 1, rounds), timed("Cool-down walk", 180), timed("Stretch", 300)])
    reps = ("reps",)
    return dict(
        thu=("Full body", [timed("Warm-up", 300),
             circuit("Agility", 2, 60, ("Side shuffles", 20, "s"), ("Line hops", 20, "s"), ("High knees", 20, "s"), ("Skater jumps", 20, "s")),
             sets("Body weight squats", 3, 15, 45, log=(), setup=45),
             sets("Push-ups", 3, 10, 60, log=reps, setup=45),
             sets("Reverse lunges, each leg", 2, 8, 45, log=(), setup=45, per=50),
             circuit("Core", 2, 30, ("Side plank, left", 20, "s"), ("Side plank, right", 20, "s"), ("Dead bug", 30, "s")),
             timed("Stretch", 180)]),
        fri=run(5),
        sat=("Upper body and core", [timed("Warm-up", 300),
             sets("Push-ups", 4, 8, 60, log=reps, setup=45, per=30),
             sets("Backpack rows", 3, 12, 60, log=reps, setup=45),
             sets("Pike push-ups", 3, 6, 60, log=reps, setup=45, per=30),
             circuit("Core", 3, 30, ("Plank", 30, "s"), ("Bicycle crunches", 30, "s"), ("Hip bridges", 30, "s")),
             timed("Stretch", 180)]),
        sun=run(6))

def secs(day, w):
    """A real morning: the work, the rests, a minute to set up each lift, and warm-up sets before the bar lifts."""
    t = 0
    for i, b in enumerate(day):
        k = b["type"]
        if k == "timed": t += b["seconds"]
        elif k == "sets": t += b["sets"] * b["_per"] + (b["sets"] - 1) * b["rest"]
        elif k == "intervals": t += b["rounds"] * (b["work"] + b["rest"])
        elif k == "circuit": t += b["rounds"] * sum(x.get("seconds", 35) for x in b["items"]) + (b["rounds"] - 1) * b["rest"]
        elif k == "stopwatch": t += b["miles"] * 720                        # 12 minutes a mile with the walks in it
        t += b.get("restAfter", 0)
        t += {"Back squat": 300, "Trap bar deadlift": 240, "Bench press": 180, "Barbell row": 120, "Romanian deadlift": 60}.get(b["name"], 0)
    return t

# What a block costs above lying still, in MET hours: times body weight in kg, that is its calories.
# MET values: the 2024 Adult Compendium of Physical Activities (pacompendium.com).
WALK, JOG, QUICK, RACE, LIFT, HEAVY, JUMPY, CORE, STRETCH = 3.8, 8.5, 10.5, 9.0, 3.5, 5.0, 7.5, 3.8, 2.3
def met_hours(day):
    t = 0
    for b in day:
        k, n = b["type"], b["name"]
        if k == "stopwatch": t += b["miles"] * 12 * (7.8 - 1) / 60          # 12 minutes a mile with the walks in it
        elif k == "intervals":
            run = {"Quick 1, easy 2": QUICK, "Race effort": RACE}.get(n, JOG); easy = 6.5 if n == "Quick 1, easy 2" else WALK
            t += b["rounds"] * (b["work"] * (run - 1) + b["rest"] * (easy - 1)) / 3600
        elif k == "timed": t += b["seconds"] * ((JOG if "jog" in n else STRETCH if n == "Stretch" else WALK) - 1) / 3600
        else:
            m = JUMPY if n in ("Agility", "Box jumps") else CORE if n == "Core" else HEAVY if n in ("Back squat", "Trap bar deadlift", "Romanian deadlift") else LIFT
            t += secs([b], 0) * (m - 1) / 3600
    return round(t, 2)

def clean(b): return {k: v for k, v in b.items() if not k.startswith("_") and v != [] and not (k in ("rest", "reps") and v == 0)}

# The word under a day's column, where the app would not find the right one in the name.
SHORT = {"Full body": "Full", "Long run": "Long", "Half marathon": "Race", "Shake the legs out": "Jog"}
def day(name, blocks, w):
    if blocks is None: return dict(name=name, rest=True)
    return dict(name=name, **({"short": SHORT[name]} if name in SHORT else {}), min=math.ceil(secs(blocks, w) / 60), met=met_hours(blocks), blocks=[clean(b) for b in blocks])
def schedule():
    weeks = [dict(note=NOTES[w - 1], days={k: day(*d, w) for k, d in week(w).items()}) for w in range(1, 13)]
    return dict(version=2, name="Half marathon and lean muscle", unit="lb", distanceUnit="mi", start=START.isoformat(), before=dict(days={k: day(*d, 0) for k, d in before().items()}), weeks=weeks, restDay=dict(name="Easy stretch", blocks=stretches()), swaps=SWAPS, info=INFO)

def calendar(s):
    """One line a day for a calendar: what it is, how long it takes, what is in it."""
    out = []
    for w in range(1, 13):
        for i, (k, (name, blocks)) in enumerate(week(w).items()):
            day = START + dt.timedelta(7 * (w - 1) + i); row = dict(date=day.isoformat(), day=f"{day:%A}", week=w, name=name)
            if blocks is None: row |= dict(rest=True)
            else:
                def line(b):
                    k = b["type"]
                    if k == "timed": return f"{b['name']}, {b['seconds'] // 60} min"
                    if k == "stopwatch": return f"{b['name']}, {b['miles']:g} miles"
                    if k == "intervals": return f"{b['name']}, {b['rounds']} rounds of {b['work'] // 60} min, {b['rest'] // 60} min walking or easy between"
                    if k == "circuit": return f"{b['name']}, {b['rounds']} rounds: " + ", ".join(x["name"].lower() for x in b["items"])
                    return b["name"] + (f", {b['sets']} x {b['reps']}" if b["reps"] and "of" not in b else "" if b.get("max") else f", {b['sets']} sets")
                row |= dict(minutes=math.ceil(secs(blocks, w) / 60), has=[line(b) for b in blocks])
                if any("miles" in b for b in blocks): row["miles"] = next(b["miles"] for b in blocks if "miles" in b)
            out.append(row)
    return out

if __name__ == "__main__":
    s = schedule(); cal = calendar(s)
    print("before the start |", " | ".join(f"{k} {d['name']} {d['min']}" for k, d in s["before"]["days"].items()))
    for w in range(1, 13):
        met = sum(d.get("met", 0) for d in s["weeks"][w - 1]["days"].values())
        print(f"week {w:2} {met:5.1f} MET h |", " | ".join(f"{r['date'][5:]} {r['name'][:9]} {'' if r.get('rest') else r['minutes']}{' (%g mi)' % r['miles'] if r.get('miles') else ''}" for r in cal if r["week"] == w))
    long = [r for r in cal if not r.get("rest") and r["day"] not in ("Saturday", "Sunday") and r["minutes"] > 60]; print("weekdays over an hour:", long or "none")
    names = {x["name"] for w in [s["before"]] + s["weeks"] for d in w["days"].values() for b in d.get("blocks", []) + s["restDay"]["blocks"] for x in b.get("items", [b])}
    print("no other way listed:", sorted(n for n in names if n not in SWAPS and n.rsplit(", ", 1)[0] not in SWAPS)); print("listed for nothing:", sorted(k for k in SWAPS if k not in names and not any(n.startswith(k + ", ") for n in names)))
    text = json.dumps(s, indent=1, ensure_ascii=False); open(sys.argv[1], "w").write(text + "\n"); print(len(text) // 1024, "KB")
    if len(sys.argv) > 2: open(sys.argv[2], "w").write(json.dumps(cal, indent=1, ensure_ascii=False) + "\n")
