# Burma Gameplay Creator

Build a web application named MY GAMING AI AGENT.

Create a professional, modern dark gaming dashboard with Burmese as the primary language.

The user is a beginner and needs a simple, easy-to-use interface.

Core sections:

Home Dashboard

Gameplay Video Analyzer

Automatic Highlight Finder

Manual Highlight Timestamp Selector

Final Edited Video Reviewer

Gaming Content Ideas

Burmese Caption and Hashtag Generator

Editing Assistant

TikTok Account Analyzer

TikTok Growth Advisor

Daily Posting Planner

Settings

IMPORTANT VIDEO REQUIREMENT:

Use 16:9 landscape format everywhere.

Keep uploaded videos and preview players at 16:9.

Never automatically crop or convert videos to 9:16.

Highlight recommendations must preserve the 16:9 format.

FINAL VIDEO REVIEW: Allow users to upload an already-edited video and review its opening hook, pacing, cuts, transitions, effects, gameplay clarity, audio, captions, framing and likely audience-retention issues. Give an explanation and prioritized improvements, plus a publish-readiness verdict.

TIKTOK ACCOUNT ANALYZER: Allow users to enter their public TikTok profile URL or username and manually enter performance statistics. Design the interface for future authorized TikTok API integration. Do not pretend live account data is available unless a real integration is configured.

DESIGN:

Dark gaming theme.

Clean dashboard with sidebar navigation.

Burmese labels and clear instructions.

Responsive on mobile and desktop.

Easy upload and preview experience.

BUILD IN STAGES: First create the complete frontend dashboard, navigation, upload screens and sample/demo data. Make all buttons and forms clearly show their status. Do not invent working AI analysis or TikTok integrations. Prepare the architecture for secure backend integration later.

Add loading, empty, success and error states for every major feature.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://burma-gameplay-creator.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/b9eb493f-8af4-5aec-84fd-68d7f130c6c8).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

## Build and deploy with GitHub Actions

Production deploys run only through the manually dispatched **Build and deploy to
Cloudflare Workers** workflow (`deploy-cloudflare.yml`), which is restricted to
the `main` branch and verifies Worker health after deploying. Pushes to `main`
do not deploy automatically.

Configure these repository Actions secrets before deploying:

- `CLOUDFLARE_API_TOKEN`: a Cloudflare API token with permission to deploy Workers.
- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account ID that owns the Worker.

Run that workflow manually from the GitHub Actions tab when needed. Vercel is not
part of this deployment workflow.


## Hero Encyclopedia

The Hero Encyclopedia is restricted to Dota 2, Mobile Legends: Bang Bang Global, and Honor of Kings Global. See the [Hero Encyclopedia user guide](docs/hero-encyclopedia-guide.md) for search, mobile navigation, comparison, matchup evidence, build ordering, patch verification and limitations.
