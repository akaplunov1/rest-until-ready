# Rest Until Ready

A rest timer for strength training. It watches your breathing and pulse through a webcam and says **Ready** when they are back near your calm level. Then it shows how much longer or shorter that was than the fixed rest you normally take.

Breathing and pulse come from the [Presage SmartSpectra SDK](https://presagetech.com/docs/smartspectra-sdk/nodejs).

> For general wellness only. This is not a medical device and cannot tell you whether exercise is safe for you.

## Run it

You need Node.js 20.12 or newer (Presage recommends 24), a webcam and a supported system: Windows x64, macOS on Apple silicon, or Linux x64/ARM64 with glibc 2.35 or newer.

```
npm install
npm run demo
```

`npm run demo` uses a simulated signal, so you can try the screen without a camera or a key. Open http://127.0.0.1:8130 to see it, and press Ctrl+C to stop it. To measure for real:

1. Get an API key at physiology.presagetech.com.
2. Copy `.env.example` to `.env` and paste the key there. Git ignores this file.
3. Run `npm start` and open http://127.0.0.1:8130.

The install is about 380 MB, because the SDK includes files for every supported system.

## How it decides

1. Before your warm-up you sit still for one to two and a half minutes. Each breathing reading is already a 30-second average, so the app waits until two averages that share no time differ by at most 1 breath per minute. It also takes the middle value of your pulse if it is steady. That is your calm level.
2. After each set you press one button and sit facing the camera.
3. **Ready** appears when breathing is at or below 1.25 × calm and pulse is at or below calm + 25 (readings and goals are rounded as on the screen), for at least 8 seconds and three breathing readings, and at least 30 seconds have passed. Pulse is the middle value of the last 10 seconds, so one reading can neither allow nor block it.
4. After 3 minutes it stops waiting and leaves the decision to you. You can also end any rest yourself.
5. For a heavy set of 5 reps or fewer, breathing settles long before the muscles do. If you choose that type, the limits are 2 and 5 minutes. Often the 2 minutes decide then, not the camera.

An unsteady breathing reading, a picture that is bad for more than a second or a gap of more than 10 seconds starts the 8 seconds again. Ready never appears while the picture is bad. If pulse had no steady reading at the start, the app uses breathing only and says so. These numbers are starting points I chose, not medical or sports science limits. They are in `RULES` in `public/rest.mjs`.

## Breaths and face

- **Breaths in and out** are counted from the chest movement trace, only when the SDK marks it as steady. That takes about 30 seconds, so the app keeps the start in memory and counts it then. If a part of the rest could not be read, the log says `(part)`. Missing breaths are never guessed.
- **Face (optional, off until you tick it).** The app shows what your expression looks like, such as neutral or happy. It is a label from the picture, not a feeling, and it never changes when a rest ends. If you talk, the app pauses the breath count and ignores the breathing number until 30 seconds later, because talking stays in the average that long. Without the face option the app cannot notice talking.
- The app does not judge health or tiredness from the face.

## Limits

- The SDK reports breathing as a 30-second average. The first number needs 30 seconds or more, and later numbers lag behind your real breathing.
- You have to sit still, with your face and chest in view and light in front of you. Dark or striped clothing and an unsteady laptop can give wrong numbers that look steady.
- After you move, the breathing number may still contain that movement for up to 30 seconds.
- Accuracy on real people has not been measured properly. One person has tried it so far: the webcam gave 27–29 frames per second, and at rest the app settled on 16 breaths per minute. The automated tests use computer-made signals.
- Presage recommends a pulse of 40–110 for best results. Right after a hard set yours may be higher.

## Consent and data handling

- The camera is off until you read the consent screen, agree and press Start measuring. The app turns it on to find your calm level and to rest, and off when each of these ends or the page closes.
- Video is processed on your computer. The app passes readings and a small preview picture from its local server to your own browser tab. Unless you start it with `--record` (below), it does not write them to disk. It does not send them over the internet. Only the newest preview picture is kept in memory.
- Expression and talking are read only if you tick the face option. They are shown live and not kept, not even in the set log.
- Started with `npm start -- --record`, the app also writes the numbers of each measurement (breathing, pulse, chest movement, picture warnings, talking) to a `measurements-….jsonl` file in this folder, to check accuracy. It is off by default, holds no picture or expression, and Git ignores it.
- Only the tab that started the camera receives readings and the picture.
- The SDK contacts Presage to check the API key and the device. Its telemetry is on by default, and this app turns it off with `enableTelemetry: false`. LLM Insights and other AI services are not used.
- The set log exists only in the open page. Clear log or closing the page removes it.
- The server listens only on this computer (127.0.0.1).

## Test

`npm test` checks the decision rules (lost and unstable signals, spikes, high pulse, time limit), the breath count, the face rules and the camera control (two tabs, closing a tab, quick stop and start, late events).
