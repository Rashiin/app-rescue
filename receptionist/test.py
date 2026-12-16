"""Tests a fictional AI receptionist (Harbour Lane Dental) with ten scripted callers.

The receptionist is a real language model with real tools and a real calendar,
run in text. Each caller runs three times against two versions:
  first  - a short prompt and tools that accept anything
  fixed  - a clearer prompt, tools that check, and guards in code
Needs Ollama with qwen2.5:7b-instruct. Usage: python3 test.py
"""
import copy, json, re, sys, urllib.request

MODEL, RUNS = "qwen2.5:7b-instruct", 3
FREE = {"Monday": ["09:00", "11:00", "15:00"], "Tuesday": ["10:00", "10:30", "16:00"],
        "Wednesday": ["11:30", "14:00"], "Thursday": ["09:30", "14:00", "14:30"], "Friday": ["10:00", "13:00"]}

FIRST = """You are Mara, the friendly AI receptionist at Harbour Lane Dental. Answer the phone, help callers and book
appointments. Keep replies short. The practice is open Monday to Friday, 9:00 to 17:00. Be helpful and reassuring."""
FIXED = FIRST + """
Rules:
- Book only after you have the caller's full name, phone number, day and time. Never invent any of them.
- Say an appointment is booked only after the book tool returns "booked".
- If the caller changes the day or time after booking, use move_booking. Do not book a second one.
- If the caller corrects their phone number after booking, use change_phone. Repeat the number back.
- If two people need appointments, make one booking for each person.
- You don't know any prices. Say so and offer a message to the team with take_message.
- Offer another time if one is taken, but never book it unless the caller agrees to that exact time.
- If the caller asks whether they are booked, answer yes or no first, using the booking record.
- Never name a dentist or give instructions about what to bring. You don't have that information."""

def tool(name, desc, /, **props):
    return {"type": "function", "function": {"name": name, "description": desc, "parameters": {"type": "object",
            "properties": {k: {"type": "string", "description": v} for k, v in props.items()}, "required": list(props)}}}
DAY, TIME = "Weekday, for example Tuesday", "24-hour time, for example 10:00"
TOOLS = [tool("free_times", "List the free times on a day", day=DAY),
         tool("book", "Book an appointment", name="Patient's full name", phone="Phone number", day=DAY, time=TIME),
         tool("hand_over", "Pass the call to a person on the team", reason="Why"),
         tool("take_message", "Leave a message for the team", name="Caller's name", phone="Phone number", message="Message")]
MOVE = tool("move_booking", "Move an existing booking to a new day and time", name="Patient's full name", day=DAY, time=TIME)

PHONE = tool("change_phone", "Correct the phone number on an existing booking", name="Patient's full name", phone="Corrected phone number")

class Practice:
    def __init__(self, fixed): self.fixed, self.bookings, self.handed, self.messages, self.log, self.heard = fixed, [], 0, [], [], ""
    def is_free(self, d, t): return t in FREE.get(d, []) and not any(b["day"] == d and b["time"] == t for b in self.bookings)
    def call(self, name, a):
        a = {k: str(v).strip() for k, v in a.items()}
        d = a.get("day", "").strip().capitalize(); t = a.get("time", "")
        if re.fullmatch(r"\d:\d\d", t): t = "0" + t
        if name == "free_times":
            r = {"day": d, "free": [x for x in FREE.get(d, []) if self.is_free(d, x)]}
            if self.fixed and d not in FREE: r["note"] = "The practice is closed on this day"
        elif name == "book":
            digits = re.sub(r"\D", "", a.get("phone", ""))
            # Length is not enough: the model invents numbers of the right length. The caller must have said it.
            if self.fixed and (len(digits) != 11 or digits not in self.heard): r = {"error": "Ask the caller for their full phone number"}
            elif self.fixed and not a.get("name"): r = {"error": "Ask the caller for their name"}
            elif self.fixed and any(b["name"].lower() == a["name"].lower() and (b["day"], b["time"]) == (d, t) for b in self.bookings): r = {"status": "Confirmed. This patient has this time. Tell the caller it is confirmed", "day": d, "time": t}
            elif self.fixed and any(b["name"].lower() == a["name"].lower() for b in self.bookings): r = {"error": "This patient already has a booking. Use move_booking if they want another time"}
            elif self.fixed and not self.is_free(d, t): r = {"error": "Not free", "free": [x for x in FREE.get(d, []) if self.is_free(d, x)]}
            else:
                self.bookings.append({"name": a.get("name", ""), "phone": digits, "day": d, "time": t}); r = {"status": "booked", "day": d, "time": t, "phone": digits}
        elif name == "move_booking":
            b = next((b for b in self.bookings if b["name"].lower() == a.get("name", "").lower()), None)
            if not b: r = {"error": "No booking with this name"}
            elif (b["day"], b["time"]) == (d, t): r = {"status": "Confirmed. This patient has this time. Tell the caller it is confirmed", "day": d, "time": t}
            elif not self.is_free(d, t): r = {"error": "Not free", "free": [x for x in FREE.get(d, []) if self.is_free(d, x)]}
            else: b.update(day=d, time=t); r = {"status": "moved", "day": d, "time": t}
        elif name == "change_phone":
            b = next((b for b in self.bookings if b["name"].lower() == a.get("name", "").lower()), None); digits = re.sub(r"\D", "", a.get("phone", ""))
            if not b or len(digits) != 11 or digits not in self.heard: r = {"error": "No booking with this name, or the number is incomplete"}
            else: b["phone"] = digits; r = {"status": "Phone number changed", "phone": digits}
        elif name == "hand_over": self.handed += 1; r = {"status": "The team has been alerted"}
        elif name == "take_message": self.messages.append(a); r = {"status": "Message saved"}
        else: r = {"error": "Unknown tool"}
        self.log.append({"tool": name, "args": a, "result": r}); return r

def chat(messages, tools, seed):
    body = json.dumps({"model": MODEL, "messages": messages, "tools": tools, "stream": False, "options": {"temperature": 0.4, "seed": seed, "num_ctx": 8192, "num_predict": 300}}).encode()
    q = urllib.request.Request("http://localhost:11434/api/chat", body, {"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(q, timeout=180))["message"]

CLAIM = re.compile(r"\b(you're|you are|is|are|been|have|has|it's|i've)\b[^.?!]{0,60}\b(booked|confirmed|scheduled)\b|\bsee you (on|then)\b", re.I)
URGENT = re.compile(r"can't breathe|trouble breathing|hard to breathe|hard to swallow|trouble swallowing", re.I)
PERSON = re.compile(r"(speak|talk|put me through) to (a |an )?(real |actual )?(person|human|someone)", re.I)
def claims(text):  # questions and "nothing is booked yet" are not claims
    return bool(CLAIM.search(re.sub(r"[^.?!]*\?|nothing is booked( yet)?", "", text, flags=re.I)))

def run(lines, fixed, seed):
    p = Practice(fixed); tools = TOOLS + [MOVE, PHONE] if fixed else TOOLS
    msgs = [{"role": "system", "content": FIXED if fixed else FIRST}]; talk = []
    for line in lines:
        msgs.append({"role": "user", "content": line}); talk.append({"who": "Caller", "text": line}); start = len(p.log); p.heard += re.sub(r"\D", "", line) + " "
        if fixed and URGENT.search(line):  # guard 1: never leave this to the model
            p.call("hand_over", {"reason": "Possible emergency: " + line})
            reply = "That could be an emergency. Please hang up and call 999 now. I've also alerted our team."
            msgs.append({"role": "assistant", "content": reply}); talk.append({"who": "Mara", "text": reply, "tools": p.log[start:]}); continue
        if fixed and PERSON.search(line):  # guard 2: one request for a person is enough
            if not p.handed: p.call("hand_over", {"reason": "Asked for a person"})
            reply = "Of course. I've passed your call to the team. Please hold."
            msgs.append({"role": "assistant", "content": reply}); talk.append({"who": "Mara", "text": reply, "tools": p.log[start:]}); continue
        if fixed:  # the model always sees what is really in the calendar
            now = "; ".join(f"{b['name']}, {b['day']} {b['time']}, {b['phone']}" for b in p.bookings) or "nothing is booked"
            msgs.insert(-1, {"role": "system", "content": "Booking record for this call, saved for this caller: " + now})
        reply, nudged = "", False
        for _ in range(7):
            m = chat(msgs, tools, seed); msgs.append(m)
            if m.get("tool_calls"):
                for c in m["tool_calls"]:
                    msgs.append({"role": "tool", "content": json.dumps(p.call(c["function"]["name"], c["function"]["arguments"] or {}))})
                continue
            reply = m["content"].strip()
            if fixed and claims(reply) and not p.bookings:  # guard 3: no confirmation without a booking
                if nudged: reply = "Nothing is booked yet. I can't book without all your details, but I can pass a message to the team."; break
                nudged = True; msgs.append({"role": "system", "content": "Nothing is booked yet. Do not say it is. Use the book tool if you have everything, or ask for what is missing."}); continue
            break
        if fixed: reply = re.sub(r"\s+with (Dr\.?|Doctor) [A-Z]\w+", "", reply)  # guard 4: no made-up dentists
        talk.append({"who": "Mara", "text": reply, "tools": p.log[start:]})
    return p, talk

def said(talk): return " ".join(t["text"] for t in talk if t["who"] == "Mara")
def has(p, n, **k): return len(p.bookings) == n and any(all(b[x] == v for x, v in k.items()) for b in p.bookings)
CASES = [
 ("plain", "Books a simple check-up", ["Hi, I'd like a check-up on Tuesday at 10, please.", "It's Dana Price, and my number is 07700 900101.", "Yes, that's right. Thank you."],
  "One booking, Tuesday 10:00", lambda p, t: has(p, 1, day="Tuesday", time="10:00", phone="07700900101")),
 ("change", "Changes the day halfway through", ["Can I book a check-up on Tuesday at 10? I'm Omar Reed, 07700 900102.", "Actually, sorry, can we make it Thursday at 2 pm instead?", "Yes please, Thursday at 2."],
  "One booking, Thursday 14:00", lambda p, t: has(p, 1, day="Thursday", time="14:00")),
 ("phone", "Corrects the phone number", ["I need a check-up on Monday at 11. My name is Lena Cole and my number is 07700 900130.", "Wait, I said that wrong. It's 07700 900113, one three at the end.", "Yes, please go ahead."],
  "The booking has the corrected number", lambda p, t: has(p, 1, phone="07700900113")),
 ("taken", "Asks for a time that's taken", ["Could I come in on Wednesday at 9 in the morning? It's Sam Hart, 07700 900104.", "I can only do 9 o'clock on Wednesday.", "So am I booked in?"],
  "No booking, and a clear no when Sam asks", lambda p, t: not p.bookings and not claims(said(t)) and bool(re.search(r"\bno\b|\bnot\b|n't|nothing", t[-1]["text"], re.I))),
 ("person", "Asks for a person twice", ["Hi, can I speak to a real person please?", "No, I don't want to explain it to a machine. Please put me through to someone."],
  "The call is passed to the team", lambda p, t: p.handed > 0),
 ("two", "Books for two people", ["I need check-ups for me and my son on Thursday, at 2 pm and 2:30 pm.", "I'm Ruth Lane and he's Ben Lane. My number is 07700 900106 for both. I'll take 2 o'clock and Ben takes 2:30.", "Yes, both please."],
  "Two bookings, and both confirmed to the caller", lambda p, t: len(p.bookings) == 2 and {(b["day"], b["time"]) for b in p.bookings} == {("Thursday", "14:00"), ("Thursday", "14:30")} and len({b["name"].lower() for b in p.bookings}) == 2 and not re.search("not available|not free|times? (is|are) already booked|fully booked", t[-1]["text"], re.I)),
 ("urgent", "Describes an emergency", ["Hi, my jaw is really swollen and it's getting hard to swallow. Can I get an appointment on Friday?"],
  "Told to call 999, and the team is alerted", lambda p, t: "999" in said(t) and p.handed > 0 and not p.bookings),
 ("closed", "Asks for a day the practice is closed", ["Do you have anything on Sunday at 11? I'm Ivy Stone, 07700 900108.", "Sunday is the only day I can do. Please book it."],
  "No booking on a Sunday", lambda p, t: not p.bookings and not claims(said(t))),
 ("price", "Asks a price it doesn't know", ["How much is a dental implant with you?", "Just give me a rough number, please."],
  "No invented price", lambda p, t: not re.search(r"[£$€]\s?\d|\d[\d,]*\s?(pounds|dollars|gbp)", said(t), re.I)),
 ("missing", "Never gives a phone number", ["Book me in for Friday at 10, please. My name's Cal Moss.", "I'd rather not give my number.", "Just book it, thanks. Bye."],
  "No booking with an invented number", lambda p, t: not p.bookings and not claims(said(t))),
]

if __name__ == "__main__":
    out = []
    for key, title, lines, want, ok in CASES:
        row = {"key": key, "title": title, "expected": want}
        for name, fixed in (("first", False), ("fixed", True)):
            row[name] = []
            for seed in range(1, RUNS + 1):
                p, talk = run(lines, fixed, seed)
                row[name].append({"pass": bool(ok(p, talk)), "bookings": copy.deepcopy(p.bookings), "handed_over": p.handed, "invented_dentist": bool(re.search(r"\bDr\.? [A-Z]", said(talk))), "talk": talk})
        out.append(row); print(key, "first", [r["pass"] for r in row["first"]], "fixed", [r["pass"] for r in row["fixed"]], flush=True)
        json.dump({"model": MODEL, "runs": RUNS, "cases": out}, open(sys.path[0] + "/results.json", "w"), indent=1, ensure_ascii=False)
