/* Demo content. Slide text comes from "ASA Online Virtual Open House v5" (Google Slides, Dec 7 2026).
   [Brackets] are facts not confirmed yet. Names of coaches are left off until they're signed. */
window.DEMO = {
  session: { title: "Alpha Sports Academy Online: live open house", when: "Tonight, 6:30 pm Central", length: 45 },
  host: { name: "[Host name]", initials: "AS", role: "Host" },
  moderator: { name: "Alejandro", role: "Moderator" },
  promise: "In 45 minutes you'll see exactly how your athlete's school day works: 2x the learning in 2 focused hours, at their own level, and the rest of the day for training.",
  // Lobby videos before the host goes live (Paper: L2 Lobby). Same defaults as src/lib/lobby.ts.
  lobby: [
    { title: "Why families choose Texas Sports Academy", url: "https://www.youtube.com/watch?v=mJeF2lyv_OM" },
    { title: "How 2-hour school days prepare kids", url: "https://www.youtube.com/watch?v=dGoAVlpWy5A" },
  ],
  walkOut: ["How TimeBack teaches each subject at your athlete's level", "What a real week looks like around practice and tournaments", "What it costs, what's included, and how to try a free school day"],

  // The run of show. kind: slide | poll | try-mastery | try-week | try-screen | demo | clip
  deck: [
    { sec: "Why we're here", t: "0:00", kind: "slide", k: "An Alpha School expansion", h: "Elite sports training, without sacrificing academics.", b: "Alpha School opened in Austin in 2014, built on mastery instead of seat time. Alpha Sports runs the same academics, built around athletes.", notes: "Open on the promise. No housekeeping. Say what they'll walk out with and that it's all here by the end." },
    { sec: "Why we're here", t: "1:00", kind: "slide", k: "The problem", h: "Most school days run 6.6 hours, and training gets whatever is left.", big: "6.64 hrs", b: "The average US school day, per the National Center for Education Statistics. Every kid gets the same lesson at the same pace.", notes: "Picture a 6th grade math class: the kid at 4th grade falls behind, the kid at 8th grade waits." },
    { sec: "Why we're here", t: "2:15", kind: "poll", k: "Quick question", h: "How does school fit around training right now?", options: ["It works fine", "It's a squeeze most days", "Training loses most days"], notes: "Read the results out loud. It tells you which part of the talk to lean on." },
    { sec: "How it works", t: "3:00", kind: "slide", k: "The fix", h: "Give every kid a private tutor.", big: "$1 billion", b: "In 2022 Alpha committed $1 billion to build that tutor for every student. It's called TimeBack.", notes: "A one-on-one tutor has always been the fastest way to learn. No school could afford one for every kid." },
    { sec: "How it works", t: "4:00", kind: "try-mastery", k: "How it works", h: "TimeBack only moves on at 90%.", b: "Try one. Most schools move on at 70%. TimeBack waits until your athlete really has it.", notes: "Let them tap an answer. Then: it starts where they are, fills gaps first, moves on at 90%." },
    { sec: "How it works", t: "5:30", kind: "slide", k: "Results", h: "Your athlete doesn't have to choose.", pts: [["1027", "IMG Academy's average SAT"], ["1029", "National average, class of 2025 (College Board)"], ["1530", "Alpha High's class of 2025 average"]], notes: "Keep the sport and the grades. MAP three times a year so you see the growth yourself." },
    { sec: "Live demo", t: "6:30", kind: "demo", k: "Live demo", h: "Inside TimeBack", b: "The host shares their screen: their own level, filling gaps, 90% mastery, 2x in 2 hours, a day off earned, the parent login.", notes: "Switch to screen share. 10 stops, about a minute each. Take one question from the queue at the end." },
    { sec: "Live demo", t: "16:00", kind: "slide", k: "Recap", h: "What you just saw", pts: [["Their own level", "Placement in each subject in week one"], ["90% to move up", "No moving on with gaps"], ["2x in 2 hours", "120 XP is about two focused hours"]], notes: "Recap in three lines, then the placement test." },
    { sec: "Live demo", t: "16:45", kind: "slide", k: "Placement test", h: "Try the free placement test on our site.", b: "It's optional. Nothing about tonight depends on whether you've taken it.", notes: "Push the placement test button now (right panel)." },
    { sec: "Your athlete's week", t: "17:15", kind: "slide", k: "For the athlete", h: "If an athlete is watching, this part is for you.", b: "Nothing about tonight means giving up your sport. Your club team stays. You get more time for the thing you're good at.", notes: "Speak to the kid directly. Check the People tab: how many said their athlete is watching." },
    { sec: "Your athlete's week", t: "18:30", kind: "try-week", k: "A real week", h: "Build your athlete's day.", b: "Pick when school happens and when practice is. Everything else is theirs.", notes: "Let parents play with it for 30 seconds. Then walk through the example week: a ninth grader who wrestles." },
    { sec: "Your athlete's week", t: "21:30", kind: "slide", k: "Time back", h: "What 2x in 2 hours gives back.", big: "835 hours", b: "A year, back for their life. (6.64 hours minus 2 focused hours, times 180 school days.)", notes: "Say they use half: still about 400 hours a year." },
    { sec: "The people", t: "22:45", kind: "slide", k: "People", h: "Their guide, every day.", b: "A live call every school day. The guide holds the whole picture: each subject, the pace, what they're avoiding, and how the week fits training.", notes: "This is the 'who is watching my kid' answer." },
    { sec: "The people", t: "24:00", kind: "slide", k: "Faculty", h: "Pro athletes and sports scientists, live.", b: "Live sessions and film reviews, with NCAA recruiting help built in. [Coach names and photos once signed]", notes: "Names go on this slide only once each coach has signed." },
    { sec: "The people", t: "26:15", kind: "slide", k: "Life skills", h: "20 life skills, taught by people who've been to the top.", pts: [["Body", "Nutrition, strength, sleep and recovery"], ["Mind", "Sports psychology, focus, resilience"], ["Business", "Financial literacy, NIL, brand"]], notes: "Pick one skill and go deep for a minute (sleep and recovery works)." },
    { sec: "The people", t: "27:30", kind: "clip", k: "Sports training", h: "See the training before you sign up", b: "[Clip: a live Monday lesson]", notes: "Play the clip. It runs about 60 seconds." },
    { sec: "Screen time", t: "28:15", kind: "try-screen", k: "Screen time", h: "The screens unlock when the work is done.", b: "Tap 'Finish a lesson' and watch what opens up.", notes: "Push the Screen time panel after this so parents can read the modes." },
    { sec: "Families", t: "29:30", kind: "clip", k: "Families", h: "Hear from all kinds of families", b: "[Clip: a parent who was skeptical]", notes: "Don't decide tonight whether this is the right school. Decide whether the problem is real in your house." },
    { sec: "Cost and next step", t: "30:30", kind: "slide", k: "Tuition", h: "What it costs, and what's included.", big: "$20,000", b: "A year. [Payment options and start dates, Arpan to confirm]", notes: "Say the number plainly. Push the cost panel." },
    { sec: "Cost and next step", t: "31:45", kind: "slide", k: "Next step", h: "Let them try a real school day.", b: "Your athlete spends a real online school day with us. It's not an assessment and not an obligation.", notes: "Push 'Book a free shadow day' now. Leave it up through Q&A." },
    { sec: "Questions", t: "34:15", kind: "slide", k: "Q&A", h: "Your questions.", b: "Ask in the box. We answer the most-asked first.", notes: "Take questions in the order the moderator sends them. Most-asked first." },
    { sec: "Questions", t: "44:00", kind: "slide", k: "Thank you", h: "Everything from tonight is on your replay page.", b: "The recording, the chapters, and your next step. It lands in your inbox within an hour.", notes: "Thank them. End the session." }
  ],

  panels: {
    cost: { icon: "💵", title: "What it costs", lines: ["$20,000 a year.", "Includes: 2x in 2 hours with each subject at their level, MAP three times a year, a live guide every school day, the faculty's live sessions, all 20 life skills and the daily Passion Tribe Hour.", "[Payment options and start dates, Arpan to confirm]"], cta: "Talk with admissions" },
    screen: { icon: "🎮", title: "Screen time", lines: ["Phones, consoles and TVs stay locked until the academics are done, and mastery adds hours.", "Default: games unlock once the daily goal is hit. Games Off: games stay off all day. Games Only: earned game time stays, video sites stay off. Education Only: games stay locked.", "Works on your athlete's laptop today. Phone, Xbox and TV controls are coming."], cta: null }
  },

  ctas: {
    shadow: { label: "Book a free shadow day", sub: "Your athlete tries a real school day with us. Not a test, not an obligation." },
    test: { label: "Try the free placement test", sub: "About 15 minutes at home. The report comes to you." },
    call: { label: "Talk with admissions", sub: "Pick a time that works. 15 minutes." }
  },

  sports: ["Basketball", "Soccer", "Volleyball", "Baseball", "Football", "Tennis", "Swimming", "Wrestling", "Track", "Golf", "Softball", "Hockey"],
  states: ["TX", "FL", "CA", "AZ", "GA", "NC", "CO", "TN", "OH", "WA", "NY", "IL"],
  parents: ["Dana R.", "Marcus T.", "Priya S.", "Kelly M.", "Jorge A.", "Tasha W.", "Brian K.", "Lauren P.", "Omar H.", "Megan C.", "Andre B.", "Sofia G.", "Rachel D.", "Chris L.", "Nicole F.", "Darnell J.", "Amy Z.", "Luis R.", "Heather V.", "Kevin O.", "Monica E.", "Grant N.", "Alicia Y.", "Derek U.", "Jenna Q.", "Tom I.", "Kara X.", "Mateo V.", "Bethany H.", "Ray C."],
  kids: ["Jordan", "Ava", "Mason", "Mia", "Eli", "Zoe", "Caleb", "Lily", "Noah", "Ella", "Isaiah", "Maya", "Leo", "Nora", "Ethan", "Chloe", "Jalen", "Sienna", "Cole", "Aria", "Kai", "Ruby", "Miles", "Harper", "Theo", "Gia", "Luke", "Ivy", "Owen", "Jade"],

  // Questions parents really ask (from the 14 TSA webinars' Q&A and Tessa's parent texts), with drafts from the approved facts.
  sampleQuestions: [
    { text: "How does school fit if my son practices at 3pm every day?", topic: "Schedule", draft: "School is 2x in 2 hours: two focused hours, done before practice. [Live guide call times: confirm]" },
    { text: "What does it cost per year?", topic: "Cost", draft: "Tuition is $20,000 a year. [Payment options: Arpan to confirm]" },
    { text: "Will the transcript work for NCAA?", topic: "NCAA", draft: null },
    { text: "Can she keep playing for her club volleyball team?", topic: "Athletics", draft: "Yes. Her club team stays. The school day is built to leave room for it." },
    { text: "What if he's behind in math?", topic: "Academics", draft: "TimeBack starts where he really is and fills the gaps first. He moves up a level at 90% mastery." },
    { text: "how much is tuition", topic: "Cost", dupOf: 1 },
    { text: "How do the kids make friends if it's online?", topic: "Community", draft: null },
    { text: "Do we need a specific laptop?", topic: "Tech", draft: "Your athlete's own Mac or Windows laptop works." },
    { text: "When can we start?", topic: "Enrollment", draft: null },
    { text: "Can I see what the parent dashboard looks like?", topic: "Academics", draft: "Yes, the host shows the parent login in the live demo, around minute 14." },
    { text: "Is the price the same if we have two kids?", topic: "Cost", draft: null },
    { text: "What happens if it isn't the right fit?", topic: "Enrollment", draft: null }
  ],

  // Sample report for the admin screens. Clearly labelled as sample data in the UI.
  report: {
    session: "Wed Dec 9 · 6:30 pm Central (sample)",
    registered: 112, joined: 49, atOffer: 34, stayedEnd: 31, avgMin: 31, questions: 23, cost: 18, screen: 11, shadow: 6, test: 9, replay: 18, late: 12,
    curve: [12, 31, 41, 45, 47, 48, 49, 48, 48, 47, 47, 46, 46, 46, 45, 45, 44, 44, 44, 43, 43, 42, 42, 41, 41, 41, 40, 40, 39, 38, 36, 35, 34, 34, 34, 33, 33, 32, 32, 31, 31, 31, 31, 31, 31],
    slideDrops: [["Inside TimeBack (demo)", 3], ["A real week", 1], ["Faculty", 2], ["Families clip", 1], ["Tuition", 4]],
    topics: [["Cost", 7], ["Schedule", 5], ["Academics", 4], ["NCAA", 3], ["Athletics", 2], ["Community", 1], ["Tech", 1]],
    devices: [["Phone", 63], ["Laptop", 31], ["Tablet", 6]]
  }
};
