# FloodGuard Online — ফ্রি মাল্টিপ্লেয়ার সেটআপ

বর্তমান ওয়েবসাইট: https://floodguardonline.vercel.app

আগের game ইতিমধ্যে deploy করা থাকলে **[1.2.1 update নির্দেশনা](UPDATE_BANGLA.md)** আগে পড়ুন। Lag ও input timing-এর সংশোধন পেতে Render backend ও Vercel frontend দুটোই নতুন সংস্করণে deploy করতে হবে। নিচের নির্দেশনা নতুন করে Free hosting setup করার জন্যও প্রযোজ্য।

## ১. GitHub আপডেট

ZIP extract করে ভেতরের project folder-এর ফাইলগুলো আগের VS Code project-এ Replace করুন। `.git` বা নিজের `.env` মুছবেন না। আগের Git repository-তেই Terminal থেকে:

```powershell
git add .
git commit -m "Configure free multiplayer hosting"
git push origin main
```

## ২. Render — Free backend

- https://dashboard.render.com/ খুলে free workspace থেকে New → Blueprint দিন। GitHub-এর FloodGuardOnline repository এবং main branch, root `render.yaml` নির্বাচন করুন।
- Configuration-এ `plan: free`, এক instance, Singapore, এক room (২–৪ জন), `/health` এবং `ALLOWED_ORIGINS=https://floodguardonline.vercel.app` আগে থেকেই দেওয়া আছে।
- Deploy/Sync করার আগে Free ($0 compute) দেখাচ্ছে কি না নিশ্চিত করুন। Paid workspace, database, disk বা compute নির্বাচন করবেন না। Payment method যোগ করবেন না। কোনো charge দেখালে থামুন। আগে Blueprint তৈরি করলে সেটিতে updated config sync করুন; দ্বিতীয় paid service তৈরি করবেন না।
- Blueprint UI ব্যবহার করা না গেলে New → Web Service থেকে একই repository, main, Docker runtime, Singapore, Free নির্বাচন করুন; Health Check Path `/health` দিন। `render.yaml`-এর envVars থেকে সব key/value হুবহু দিন। এক instance রাখুন, Auto Deploy বন্ধ রাখুন। Root directory ফাঁকা (repository root), Dockerfile `./Dockerfile`।
- Service Live হলে Render যে প্রকৃত HTTPS address দেয় সেটি কপি করুন। Browser-এ তার শেষে `/health` যোগ করে খুলুন; `ok: true` এবং `protocolVersion: 1.2.1` দেখা প্রয়োজন। Server ঘুমিয়ে থাকলে প্রায় এক মিনিট বা তার বেশি সময় লাগতে পারে; JSON আসার পরেই room তৈরি করুন।

## ৩. Vercel — আগের website-এ সংযোগ

https://vercel.com/dashboard → বর্তমান FloodGuardOnline project → Settings → Environment Variables → Production।

Key: `VITE_MULTIPLAYER_URL`

Value: Render-এর আসল HTTPS URL-এ `https://` বদলে `wss://` দিন। `/health` বা website-এর Vercel URL দেবেন না। কোনো fake hostname দেবেন না। পুরোনো regional `VITE_MULTIPLAYER_SERVERS` থাকলে এবং ব্যবহার না করলে সরিয়ে দিন। Save → Deployments → Redeploy। Node 24.x ও Vite preset বজায় রাখুন।

তারপর https://floodguardonline.vercel.app খুলে Online co-op → Create Room। বন্ধুদের invite link দিন। আলাদা ইন্টারনেট দিয়ে প্রথমে ২ জন, পরে ৩–৪ জন দিয়ে পরীক্ষা করুন।

## খরচ ও সীমা

Render Free এবং Vercel Hobby (personal, non-commercial use) ব্যবহার করলে included quota-র মধ্যে $0 hosting সম্ভব। Render-এ 750 free instance hours/workspace/month, bandwidth ও build limits আছে; payment method ছাড়া quota শেষ হলে অতিরিক্ত charge-এর বদলে free service বা নতুন build বন্ধ হতে পারে। ১৫ মিনিট traffic না পেলে free backend sleep করতে পারে। 0.1 CPU, 512 MB RAM-এ চারজনের performance এখানে পরীক্ষা করা হয়নি। Restart হলে in-memory room হারিয়ে যায়। Free plan সবসময় চালু বা lag-free থাকবে এমন নিশ্চয়তা নেই।

নতুন কোনো source-code edit করার দরকার নেই, কিন্তু Render-এ deploy এবং Vercel-এ বাস্তব backend URL দেওয়া বাধ্যতামূলক। GitHub বা live website-এ এই ZIP প্রস্তুত করার সময় কোনো পরিবর্তন করা হয়নি।

References: https://render.com/docs/free · https://render.com/docs/blueprint-spec · https://vercel.com/docs/plans/hobby
