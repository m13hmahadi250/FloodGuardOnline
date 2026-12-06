# Flood Guard 1.2.1 — lag, graphics ও Escape update

এই প্যাকেজ আগের Free Hosting সংস্করণের উপর তৈরি। Single-player missions, সব assets এবং Render Free configuration রাখা হয়েছে। নতুন input timing-এর জন্য **frontend ও backend—দুটোই এই একই সংস্করণে update করতে হবে।** শুধু Vercel redeploy করলে multiplayer-এর সম্পূর্ণ সংশোধন পাওয়া যাবে না।

## ১. VS Code-এর পুরোনো project update করুন

1. ZIP extract করুন। ভিতরের `FloodGuard_Online_Coop_Final_Production` folder খুলুন।
2. এই folder-এর **সব contents** আপনার GitHub-linked project folder-এ copy/replace করুন। নিজের `.git` folder এবং আসল `.env` files মুছবেন না। ZIP file-টিকে শুধু repository-তে upload করবেন না।
3. VS Code terminal-এ existing repository থেকে:

```sh
git add .
git commit -m "Fix co-op movement, adaptive graphics and pause controls"
git push origin main
```

Branch আলাদা হলে `main`-এর বদলে আপনার branch ব্যবহার করুন। Force push প্রয়োজন নেই। GitHub-এ আপনি নিজেই push করবেন; এই project-এর script নিজে upload করে না।

## ২. Render backend update করুন — Free plan অপরিবর্তিত

1. চলমান game শেষ করে আপনার আগের **Render Web Service** খুলুন। নতুন/দ্বিতীয় service বানানোর প্রয়োজন নেই।
2. Plan **Free** রাখুন। `MAX_ROOMS=1` একটি room-এর সীমা; সেই room-এ ২–৪ জন খেলতে পারে।
3. **Manual Deploy → Deploy latest commit** দিন। Blueprint ব্যবহার করলে updated configuration sync করা আছে কি না দেখুন। Auto-deploy ইচ্ছাকৃতভাবে off, তাই GitHub push করলেই backend বদলাবে—এমন ধরে নেবেন না।
4. আপনার বাস্তব backend-এর HTTPS address-এর শেষে `/health` যোগ করে খুলুন। `ok: true`, `game: "Flood Guard"`, `protocolVersion: "1.2.1"` না আসা পর্যন্ত অপেক্ষা করুন।
5. আগের সঠিক `ALLOWED_ORIGINS` রাখুন। বর্তমান website-এর জন্য এটি `https://floodguardonline.vercel.app`—শেষে slash নেই। অন্য domain হলে dashboard-এর environment variable বদলালেই হবে।

Backend redeploy হলে পুরোনো in-memory room শেষ হবে। Update-এর পরে নতুন room খুলুন।

## ৩. Vercel frontend redeploy করুন

1. Existing Vercel project-এ একই নতুন GitHub commit deploy করুন।
2. `VITE_MULTIPLAYER_URL`-এ আপনার **আগের বাস্তব Render backend-এর WSS URL** রাখুন। Backend hostname না বদলালে এই variable বদলানোর দরকার নেই।
3. Value-তে `/health`, dashboard link, আপনার Vercel frontend address, অথবা example hostname বসাবেন না।
4. Framework **Vite**, Node **24.x**। `vercel.json` install/build commands দেয়। Dashboard-এ custom override থাকলে repository configuration ব্যবহার করতে দিন।
5. Deploy শেষ হলে আপনি ও বন্ধুরা পুরোনো game tabs বন্ধ করে website আবার খুলুন; Windows-এ `Ctrl+Shift+R` দিয়ে নতুন bundle reload করতে পারেন। নতুন room তৈরি করে join করুন।

এই release-এ npm-এর `cache-dir` warning-এর unsupported environment key শুধু Vercel install/build commands থেকে বাদ দেওয়া হয়। `esbuild@0.28.2` ও `msgpackr-extract@3.0.7`-এর প্রয়োজনীয় install scripts নির্দিষ্ট version অনুযায়ী অনুমোদিত। [বিস্তারিত](docs/BUILD_WARNINGS.md)।

## ৪. Controls ও graphics

- **Escape / P:** pause menu খুলুন বা resume করুন। Resume, Controls ও Main menu button আছে।
- **Online pause:** আপনার controls neutral/brake হবে; অন্য খেলোয়াড়দের shared mission চলতে থাকবে। Main menu দিয়ে room ছাড়তে পারবেন।
- Team chat/map অথবা graphics settings খোলা থাকলে Escape আগে সেই panel বন্ধ করবে। আবার Escape-এ game menu খুলবে।
- **Graphics → Auto** দিয়ে শুরু করুন। Adaptive mode প্রথমে ব্যয়বহুল optional effects কমায়, পরে resolution কমায়; আপনার saved texture quality বদলায় না। Manual settings থাকলে সেগুলো রাখা হয়।
- **Graphics → Performance instruments** চালু করলে FPS, frame time, render load, network RTT, jitter, buffer এবং server update-এর age দেখা যায়।
- FPS কম কিন্তু network update নিয়মিত হলে graphics/hardware load দেখুন। FPS ভালো কিন্তু update age/jitter বড় হলে connection বা server scheduling পরীক্ষা করুন। একা ping দিয়ে render lag বিচার করবেন না।

## ৫. Free hosting-এর বাস্তব সীমা

Render Free-এর CPU/RAM সীমা এবং idle cold start থাকে। ঘুমন্ত backend হলে `/health`-এ JSON আসার পরে room খুলুন। সক্রিয় খেলার inbound WebSocket messages activity হিসেবে ধরা হয়; active-game lag-কে শুধু idle sleep বলা ঠিক নয়। একাধিক browser game tab অপ্রয়োজনে খোলা রাখবেন না।

এই প্যাকেজের source fixes, local simulation tests ও browser checks-এর প্রকৃত ফল [verification report](docs/SMOOTHNESS_VERIFICATION.md)-এ আছে। আপনার বাস্তব Render service, দূরদেশের বন্ধুদের internet connection বা আপনার GPU-তে 60 FPS এখানে নিশ্চিত করা হয়নি। Free hosting-এ competitive-game ধরনের latency/FPS-এর নিশ্চয়তা দেওয়া যাচ্ছে না। কোনো paid plan স্বয়ংক্রিয়ভাবে যোগ করা হয়নি।
