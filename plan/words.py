"""The words of the plan: another way to do each exercise, a line for each week, and the info page.

A key without its side covers both sides ("Side plank" is "Side plank, left" and "Side plank, right").
Each other way is [when, what to do]. Nothing about a person goes in here: the file is public.
"""
SWAPS = {
    # Monday
    "Warm-up": [["No treadmill or room to walk", "March in place and do easy jumping jacks for 5 minutes, then 10 leg swings each side."]],
    "Box jumps": [["No box", "Squat jumps, same sets and reps. Land softly and stand still before the next one."],
                  ["Sore knees or a low ceiling", "Quick step-ups on a stair, 8 each leg."]],
    "Back squat": [["No rack or bar", "Goblet squat: hold your heaviest dumbbell at your chest, 12 reps, 3 seconds down."],
                   ["No weights", "Split squats with your back foot on a chair, 12 each leg."]],
    "Romanian deadlift": [["No bar", "The same move with a dumbbell in each hand, 10 reps."],
                          ["No weights", "Single-leg hip bridges on the floor, 12 each leg."]],
    "Leg press": [["No leg press", "Walking lunges with dumbbells, 10 each leg."],
                  ["No weights", "Wall sit, 45 seconds a set."]],
    "Calf raises": [["No weight or machine", "One leg at a time on the edge of a stair, slow, 12 each leg."]],
    "Side plank": [["Too hard, or a sore shoulder", "Rest your bottom knee on the floor and keep your hips up."]],
    "Dead bug": [["Your back lifts off the floor", "Bird dog: on hands and knees, reach the opposite arm and leg, 40 seconds."]],
    # Wednesday
    "Trap bar deadlift": [["No trap bar", "Straight bar deadlift, same reps, a little lighter."],
                          ["No bar at all", "Dumbbell deadlift with your two heaviest, 12 reps."]],
    "Bench press": [["No bar, or lifting without safety bars", "Dumbbell bench press, 10 reps."],
                    ["No bench", "Dumbbell press lying on the floor, 12 reps."],
                    ["No weights", "Push-ups with your feet on a chair. Stop 2 short of your most."]],
    "Pull-ups, best set": [["No bar today", "Leave the test for the next day you have one, and do cable pulldowns, 10 reps."]],
    "Push-ups, best set": [["Sore wrists", "Hold a pair of dumbbells on the floor as handles."]],
    "Pull-ups": [["No bar", "Cable pulldowns, 10 reps. If the pulley sits low, cable rows."],
                 ["Out of reps", "Step up to the top and lower yourself for 4 seconds."],
                 ["No gear at all", "Rows with a loaded backpack, 15 reps."]],
    "Dumbbell shoulder press": [["No dumbbells", "Straight bar press, standing, 8 light reps."],
                                ["No weights", "Pike push-ups with your hips high, 8 reps."]],
    "Push-ups": [["Out of reps", "Put your hands on the bench or a chair and finish the set."],
                 ["Too easy", "Put your feet on the bench or a chair."],
                 ["Sore wrists", "Hold a pair of dumbbells on the floor as handles."]],
    "Cable face pull": [["No cable", "Bend over and raise light dumbbells out to the sides, 15 reps."],
                        ["No weights", "Lie face down and lift your arms in a Y, 15 reps."]],
    # Friday
    "Dumbbell bench press": [["No dumbbells", "Straight bar bench press, 10 reps, lighter than on strength day."],
                             ["No weights", "Push-ups with your hands wide. Stop 2 short of your most."]],
    "Barbell row": [["No bar", "One-arm dumbbell row with a hand on the bench, 10 each arm."],
                    ["No weights", "Rows with a loaded backpack, 15 reps."]],
    "Cable curl": [["No cable", "Dumbbell curls, 12 reps."]],
    "Cable pushdown": [["No cable", "Hold one dumbbell overhead and bend your elbows behind you, 12 reps."],
                       ["No weights", "Push-ups with your hands close together, 10 reps."]],
    "Lateral raise": [["No light dumbbells", "One arm at a time on the cable, or a water bottle in each hand, 20 reps."]],
    "Hanging knee raise": [["No bar, or tired hands", "Lie down and raise straight legs, 12 reps."]],
    "Plank": [["Too hard", "Drop your knees, keep a straight line from head to knees."],
              ["Too easy", "Lift one foot, switch halfway."]],
    "Cable chop, each side": [["No cable", "Sit, lean back and turn side to side with a dumbbell, 10 each side."],
                              ["No weights", "Bicycle crunches, 10 each side."]],
    # Thursday
    "Side shuffles": [["No room", "Quick side steps over a line on the floor."]],
    "Line hops": [["Sore ankles or shins", "Fast feet in place, staying low."]],
    "High knees": [["Need to be quiet", "March fast with high knees and no jump."]],
    "Skater jumps": [["Sore knees or a slick floor", "Side lunges, one side then the other."]],
    "Box step-overs": [["No box", "Step-ups on a stair, switching legs."]],
    # Runs
    "Easy run": [["Bad weather", "Treadmill, same running and walking minutes."],
                 ["Bad weather and no treadmill", "Walk up and down a flight of stairs for the running minutes, step in place for the walking ones."],
                 ["Sore legs", "Walk the same minutes, uphill if you can, or ride a bike."]],
    "Quick 1, easy 2": [["On the treadmill", "Go about 1.5 mph faster for the quick minute, then back down."],
                        ["No running today", "Walk a steep incline for the quick minute, flat for the easy two."]],
    "Race effort": [["On the treadmill", "Same effort at a 1 percent incline."],
                    ["Tired legs", "Make it an easy run for the same minutes."]],
    "Long run": [["Bad weather", "Treadmill, same miles and the same walk breaks."],
                 ["Not enough time", "Do the miles you can. Do not add them to another day."],
                 ["Sore legs", "Walk the whole distance, or as much of it as feels fine."]],
    "Easy jog": [["Sore or nervous legs", "Walk instead. Nothing today makes you fitter for tomorrow."]],
    # The days before the start
    "Body weight squats": [["Too easy", "Take 3 seconds on the way down and hold the bottom for one."],
                           ["Sore knees", "Sit down on a chair and stand up again, same reps."]],
    "Reverse lunges, each leg": [["Losing your balance", "Keep a hand on a wall or a chair."],
                                 ["Sore knees", "Hip bridges on one leg, 10 each leg."]],
    "Backpack rows": [["A pull-up bar", "Pull-ups, 3 sets of 4. Stop with 3 good reps left."],
                      ["No backpack", "Lie face down, arms out in front, and pull your elbows down to your ribs, 15 slow reps."]],
    "Pike push-ups": [["Too hard", "Put your hands on a chair or a bed, hips high, same reps."],
                      ["Sore shoulders", "Plank, and touch each shoulder in turn, 10 each side."]],
    "Bicycle crunches": [["Sore neck", "Dead bug: on your back, reach the opposite arm and leg, 30 seconds."]],
    "Hip bridges": [["Too easy", "One leg at a time, switch halfway."]],
    # Rest days
    "Calf against the wall": [["No wall", "Stand on a stair and let one heel hang."]],
    "Kneeling hip stretch": [["Hard floor", "Put a pillow under the knee, or stand in a long lunge."]],
    "Hamstring with a towel": [["No towel", "Sit with one leg straight and lean toward your toes."]],
    "Figure four": [["Tight on the floor", "Sit on a chair and rest one ankle on the other knee."]],
    "Standing quad": [["Losing your balance", "Lie on your side and pull the top heel in."]],
    "Chest in a doorway": [["No doorway", "Clasp your hands behind you and lift them."]],
    "Child's pose": [["Sore knees", "Lie on your back and hug your knees."]],
}

NOTES = [
    "Find your weights this week. Stop each lift with 3 good reps left. Strength day tests your best set of pull-ups and push-ups.",
    "The full weights start. Lift with 2 good reps left in most sets. The long run is on Friday this week.",
    "Runs move to 3 minutes running, 1 walking.",
    "An easy week on purpose: one set fewer everywhere and a shorter long run.",
    "Squats go heavier for fewer reps. Wednesday tests pull-ups and push-ups again. Thursday adds quick minutes.",
    "Long run up to 7 miles. Keep the walk breaks.",
    "The first long run where you eat and drink on the way.",
    "Up to 9 miles. Leg weights hold steady while the long run climbs.",
    "An easy week on purpose, with no long run. Last test of pull-ups and push-ups on Wednesday.",
    "The longest run before the race: 10 miles.",
    "The taper starts. Less running and one set fewer, same weights.",
    "Race week. Two light days, a short run Tuesday and Thursday, then the half marathon on Sunday.",
]

INFO = [
    {"title": "How heavy", "lines": [
        "End most sets with 2 good reps still in you.",
        "Every set hit its reps like that? Next time add 5 lb to upper-body lifts and 10 lb to leg lifts.",
        "Heaviest dumbbells feel easy? Take 3 seconds on the way down, then go up to 15 reps.",
        "Lifting alone: set the rack's safety bars before you squat or bench."]},
    {"title": "How fast", "lines": [
        "Easy: you can talk in full sentences. Most running is this.",
        "Quick: a few words at a time.",
        "Race effort: a pace you could hold for more than two hours.",
        "Walk breaks count as part of the run. Take them from the start, not when you are tired."]},
    {"title": "Long runs, food and water", "lines": [
        "From 8 miles up, take 30 to 60 grams of carbs an hour. A gel or a banana is about 25.",
        "Drink when you are thirsty, about 2 to 3 cups an hour.",
        "Try on long runs what you plan to use in the race. Nothing new on race day."]},
    {"title": "Rest", "lines": [
        "Sleep 7 hours or more. It counts as much as any set.",
        "Bad night or heavy legs: do the day with one set fewer, or walk the run."]},
    {"title": "If you miss a day", "lines": [
        "Let it go and do today's workout. Don't double up.",
        "Short week? Keep the long run first, then legs, then strength.",
        "Missed a long run? Do that distance the next week."]},
    {"title": "When to stop", "lines": [
        "Pain that changes how you run: stop and walk home. No running until walking feels normal. If it lasts a week, have someone look at it.",
        "Chest pain or feeling faint: stop and get help right away."]},
    {"title": "Race week", "lines": [
        "Eat more bread, rice and pasta from Thursday on.",
        "Eat breakfast 1 to 4 hours before the start, something you have had before a long run.",
        "Start slower than feels right, and take your first walk break at 5 minutes."]},
]
