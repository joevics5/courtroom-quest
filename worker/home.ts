// The home page is the game itself, so its HTML is an empty shell that React fills in. Search engines
// need real text in that shell. This turns the shell into an indexable page for the clean address "/"
// only: it swaps the noindex tag, adds a canonical address and structured data, and puts an introduction
// inside #root. React replaces that introduction as soon as the game starts, so players never see a change.
//
// The shell stays noindex everywhere else, and if any piece below is missing from the shell the page is
// returned untouched (still noindex), so a markup change can never make the app indexable by accident.

const SITE = 'https://www.courtroomgambit.app';

const JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'VideoGame',
  name: 'Courtroom Gambit',
  url: `${SITE}/`,
  description:
    'Prosecute or defend. Pick a side, build your case, question the witnesses and argue to a jury in a 3D courtroom. Play against AI, in a live 1v1 or with a friend.',
  genre: ['Strategy', 'Simulation'],
  gamePlatform: 'Web browser',
  applicationCategory: 'Game',
  playMode: ['SinglePlayer', 'MultiPlayer'],
  inLanguage: ['en', 'es', 'it'],
  image: `${SITE}/og-image.jpg`
};

const INTRO = `<style>
body{margin:0;background:#1b1530}
.seo-home{min-height:100vh;max-width:820px;margin:0 auto;padding:28px 18px 48px;color:#efeaff;font:17px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.seo-home a{color:#f5c542}.seo-home h1{margin:0 0 8px;font:clamp(44px,12vw,76px)/.92 Bangers,Impact,sans-serif;letter-spacing:.02em;color:#fff}
.seo-home h2{margin:30px 0 8px;font:clamp(28px,7vw,36px)/1 Bangers,Impact,sans-serif;letter-spacing:.03em;color:#f5c542}
.seo-home .k{margin:0 0 6px;font:700 14px/1 system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#f5c542}
.seo-home .tag{margin:0 0 16px;font:clamp(22px,6vw,28px)/1.1 Bangers,Impact,sans-serif;letter-spacing:.03em;color:#f5c542}
.seo-home .b{display:inline-block;margin:10px 0 0;background:#f5c542;color:#1b1530;font:24px/1 Bangers,Impact,sans-serif;letter-spacing:.04em;text-decoration:none;padding:14px 24px 11px;border-radius:12px;border-bottom:4px solid #b88a14}
.seo-home p{margin:0 0 12px}.seo-home ol{padding-left:24px;list-style:decimal}.seo-home ul{padding-left:24px;list-style:disc}.seo-home li{margin:0 0 8px}.seo-home small{color:#b9b0d6}
</style>
<main class="seo-home">
<p class="k">Free to start · plays in your browser</p>
<h1>Courtroom Gambit</h1>
<p class="tag">Prosecute or defend. Every case has a loophole.</p>
<p>Courtroom Gambit is a courtroom game you play in your browser. Pick a side, build your case, question the witnesses and argue to a jury to win the verdict. There is nothing to download, and your first game needs no account.</p>
<p>Play against an AI opponent, challenge another player in a live 1v1, or share one device with a friend. The trial plays out in a 3D courtroom with a judge, a bailiff and a jury. The game is available in English, Spanish and Italian.</p>
<h2>How a case works</h2>
<ol>
<li><strong>Pick a case and a side.</strong> Prosecute or defend.</li>
<li><strong>Build your case.</strong> Study the witnesses and the evidence, and look for the loophole.</li>
<li><strong>Question the witnesses.</strong> See how each story holds up.</li>
<li><strong>Argue to the jury.</strong> Make your case and wait for the verdict.</li>
</ol>
<h2>Ways to play</h2>
<ul>
<li><a href="/play-lawyer-game">Play a free lawyer game in your browser</a></li>
<li><a href="/courtroom-simulator">Run a trial in the 3D courtroom simulator</a></li>
<li><a href="/multiplayer-attorney-game">Take another lawyer to court in a live 1v1</a></li>
</ul>
<p><a class="b" href="/">Play free</a></p>
<p><small>Courtroom Gambit is a game for entertainment and learning. It is not legal advice. <a href="/privacy.html">Privacy</a> · <a href="/terms.html">Terms</a></small></p>
</main>`;

const ROBOTS_META = /<meta\s+name="robots"[^>]*>/i;
const EMPTY_ROOT = '<div id="root"></div>';

export function homeShell(html: string): string {
  if (!ROBOTS_META.test(html) || !html.includes(EMPTY_ROOT) || !html.includes('</head>')) return html;
  return html
    .replace(ROBOTS_META, '<meta name="robots" content="index, follow, max-image-preview:large" />')
    .replace('</head>', `<link rel="canonical" href="${SITE}/" />\n<script type="application/ld+json">${JSON.stringify(JSON_LD)}</script>\n</head>`)
    .replace(EMPTY_ROOT, `<div id="root">${INTRO}</div>`);
}
