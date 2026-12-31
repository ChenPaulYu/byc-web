# byc-web

Personal portfolio website for Bo-Yu Chen — Researcher // Engineer // Builder.

## Features

- **Interactive 3D MPC Controller** — Playable music production interface with configurable pads, samples, and loop
- **Admin Dashboard** — Full CMS at `/admin` for managing all content from the browser
- **Config-Driven Content** — Blog, projects, news, CV, and site settings editable without touching code
- **Markdown Everything** — All content in markdown files with YAML frontmatter
- **Mobile Optimized** — Responsive design with touch controls
- **SEO Ready** — Open Graph, Twitter Cards, per-page titles, favicon

## Quick Start

### Development

```bash
npm install

# Start the public site (http://localhost:3000)
npm run dev

# Start the admin dashboard (http://localhost:3001 + API on :3002)
npm run admin

# Build for production (builds both public site and admin)
npm run build

# Generate CV PDF
npm run build:cvpdf
```

The homepage plays compressed copies of the WAV masters in `public/samples`, which stay as
fallbacks: 16-bit FLAC for the pads and AAC for the loop. AAC adds silence at both ends, so the
loop is wrapped in its own tail and head and carries its true length in its name
(`<master>.loop-<seconds>.m4a`); playback repeats exactly that stretch. After editing a configured
master, run `npm run samples:encode` (requires FFmpeg) and commit both files. Any other file can be
chosen in `public/mpc.config.json` or MPC Assets and plays as it is.

`public/model.glb`, the figure that used to stand on the instrument, is no longer shown. The admin
can still replace it, and the production build still packs it.

The homepage room is drawn from `public/room`: `room.glb` (Draco, decoded by `public/draco`, copied
from three.js) holds the shapes, and `day`, `dusk` and `night` each hold one picture per group with
that light, rendered in Blender. The hour in Taipei chooses, and around dawn and
dusk two of them are blended (`timeOfDay.ts` holds the hours). `?time=day`, `dusk`, `night` or a time
such as `?time=17:30` shows another. Each picture comes as AVIF in a small size to open the
room with, a medium one for phones and a full one; WebP copies serve browsers without AVIF. The chair is lit at four
quarter turns, `ball` and `floor` hold the light the football takes from its place. `*-desk` and `*-globe` hold what turning
either lamp over does to the light, and `*-shade`
holds the light left when the window blind is down, and `public/sounds/blind.m4a` its sounds;
those, the voices of the two toys (`pals.m4a`) and the footsteps (`steps.m4a`) and
the small things (`things.m4a`, `tunes.m4a`) were generated with OpenAI audio. Visitors walk: a tap on the floor, the wheel, a pinch or the up and down arrows (`walk.ts`). If the room cannot load, the live-lit room in `Stage.tsx` and
`DeskGear.tsx` is shown instead.

### Admin Dashboard

The admin dashboard lets you manage all site content:

| Section | What you can do |
|---------|----------------|
| **Blog** | Create, edit, delete posts. Toggle draft/published, pin posts |
| **Projects** | Create, edit, delete. Set category, importance, links |
| **News** | Create, edit, delete announcements, updates, events |
| **About** | Edit the about page markdown |
| **CV** | Edit all CV sections, toggle visibility, add custom sections |
| **Settings** | Site title, description, social links |
| **Images** | Upload, browse, copy paths, delete images |
| **MPC Assets** | Configure pad assignments, BPM, loop, upload samples/model/video |

**Local:** `npm run admin` → http://localhost:3001

**Deployed:** https://boyuchen.dev/admin (password protected)

### Deployment (Vercel)

The site is deployed on Vercel. Both the public site and admin dashboard deploy together.

**Environment variables for Vercel:**

| Variable | Required | Description |
|----------|----------|-------------|
| `VITE_ADMIN_PASSWORD` | No | Admin login password (default: `byc123`) |
| `VITE_GITHUB_TOKEN` | Yes (for deployed admin) | GitHub classic token with `repo` scope |
| `VITE_GITHUB_OWNER` | No | GitHub username (default: `ChenPaulYu`) |
| `VITE_GITHUB_REPO` | No | Repository name (default: `byc-web`) |
| `VITE_GITHUB_BRANCH` | No | Branch name (default: `main`) |
| `VITE_VERCEL_DEPLOY_HOOK` | No | Deploy hook URL — adds a "Deploy Site" button to admin sidebar |

## Project Structure

```
byc-web/
├── public/
│   ├── content.config.json       # Content registry
│   ├── cv.config.json            # CV data
│   ├── mpc.config.json           # MPC pad/loop/BPM config
│   ├── favicon.svg               # MPC favicon
│   ├── og-image.png              # Social sharing image
│   └── content/
│       ├── about.md              # About page
│       ├── projects/             # Project markdown files
│       ├── blog/                 # Blog post markdown files
│       └── news/                 # News/update markdown files
├── src/                          # Public site
│   ├── components/
│   │   ├── LandingScene.tsx      # Landing route, Canvas, camera, and nav shell
│   │   ├── landing/              # MPC composition, layout, audio, primitives, overlays
│   │   ├── MarkdownRenderer.tsx  # Markdown display
│   │   └── NavBar.tsx            # Navigation
│   ├── pages/                    # Route pages
│   └── utils/
│       ├── contentLoader.ts      # Content orchestration
│       ├── contentSource.ts      # Markdown fetchers
│       └── contentConfig.ts      # Content registry loader
├── admin/                        # Admin dashboard (separate Vite app)
│   └── src/
│       ├── App.tsx               # Dashboard shell + auth gate
│       ├── api.ts                # API switcher (local/GitHub)
│       ├── local-api.ts          # Express API client
│       ├── github-api.ts         # Compatibility facade
│       ├── api-types.ts          # Shared API contracts
│       └── github/               # Focused GitHub transport modules
│       ├── components/           # Sidebar, editor, table, toolbar
│       └── pages/                # Dashboard pages
├── server/                       # Local API server (dev only)
│   ├── index.ts                  # Express entry point
│   ├── routes.ts                 # Route composer
│   ├── routes/                   # Content, asset, and settings routes
│   └── storage/                  # Storage abstraction
│       ├── adapter.ts            # Interface
│       └── local.ts              # Filesystem implementation
└── scripts/
    └── render-cv-pdf.mjs         # Playwright PDF generator
```

## Content Management

### Using the Dashboard (Recommended)

Visit `/admin` to manage content visually. Changes on the deployed version commit directly to GitHub and trigger auto-deploy.

### Manual Editing

All content is in `public/content/` as markdown with YAML frontmatter. See [docs/content-guide.md](./docs/content-guide.md) for details.

### Content Ordering

- **Projects**: `pinned` → `importance` (0-10) → alphabetical
- **Blog**: `pinned` → newest date → alphabetical
- **News**: newest date first

## Design contract

The site's visual language and review checklist live in [docs/core/site-style.md](./docs/core/site-style.md). Use it when adding or changing public pages, admin screens, components, or visual tokens.

## Tech Stack

- **React 19** + TypeScript + Vite 6
- **React Three Fiber** — 3D graphics with Three.js
- **Tailwind CSS** — Utility-first styling
- **Tone.js** — Web Audio framework
- **Express** — Admin API server (local dev)
- **GitHub Contents API** — Remote content editing (deployed)

## License

© 2025 Bo-Yu Chen. All rights reserved.
