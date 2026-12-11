# YouTube Multi-Viewer

Watch up to 10 YouTube videos together in one browser tab. Paste one link per line, choose **Load videos**, then select **Play all**. Videos start muted, and each player has its own volume control.

## Deploy on Vercel

1. Push the contents of this folder to a GitHub repository. Keep `vercel.json` and the `site` folder at the repository root.
2. In [Vercel](https://vercel.com/new), import the GitHub repository and choose **Deploy**.

`vercel.json` sets the framework to **Other**, skips installation and build commands, and serves the files in `site`. The viewer requires no environment variables. [Vercel static build settings](https://vercel.com/docs/builds/configure-a-build#skip-build-step)

## Run locally

On Windows, double-click **Start Viewer.cmd**. On macOS or Linux, run `python3 serve.py` from this folder. The launcher requires Python 3.7 or newer.

The local viewer requires no sign-in. Playback requires an internet connection and videos that allow embedding.
