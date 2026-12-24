// Every setting's starting value, and the ready-made setups for people.
export const DEFAULT_SETTINGS = {
  ads: true, adsSkipped: 0, blockedCount: 0, repeats: 0,
  noai: false,          // skip posts marked as made by AI
  words: '',            // curated feeds: hold posts with these words for review
  block: '',            // everyone: drop posts with these words
  nsfw: 'drop',         // posts a site marks as adult or sensitive: drop | hold | mark
  hours: 3, cap: 2000, perCheck: 15, maxAge: 3, waitDays: 14, video: true, videoMax: 40, dedupe: true,
  bridges: [],          // your own feed bridges (RSSHub, RSS-Bridge...), which may be on your network
  // Your own AI server (Ollama) looks at new pictures before they reach curated feeds.
  // who: curated (only curated feeds wait) | all (everyone waits). unchecked: hold | allow.
  ai: { on: false, url: '', model: 'llava', who: 'curated', unchecked: 'hold' },
  aiChecked: 0, aiHeld: 0,
};
export const LIMITS = { hours: [1, 168], cap: [50, 1e6], perCheck: [1, 50], maxAge: [1, 60], waitDays: [1, 90], videoMax: [1, 200] };
export const LIGHT_WORDS = 'politics, election, trump, biden, president, war, gun, shooting, killed, dead, death, nsfw, porn, sex, drugs, cocaine, suicide, blood, gore, nazi, israel, gaza, ukraine, russia, nato, abortion';

export const ORDERS = ['mix', 'story', 'newest', 'top', 'shuffle'];
export const DEFAULT_PREFS = {
  order: 'mix',         // mix (takes turns between sources) | story (oldest new one first) | newest | top | shuffle
  limit: 0,             // Everything mode: most memes per day, 0 for no limit
  autoplay: 0,          // seconds per meme, 0 to swipe yourself
  captions: true, source: true, links: false, save: true, ask: true, filters: true, hide: true, send: true,
  videos: true, sound: false,
  adult: false,         // sees adult posts, when the house rules let them in
  blur: true,           // adult posts stay blurred until tapped
  profiles: true,       // may make and change their own profiles (anyone can swap between the ones they have)
  all: true,            // show Everything next to their profiles
  quiet: '',            // "21:00-07:00" closes the feed overnight
};
export const PRESETS = {
  me: { label: 'Just me', note: 'Everything, a mix of all your sources, with links to the original and the live filter.', mode: 'open', pack: 20, keep: 7, prefs: { links: true } },
  kid: { label: 'Young kid', note: 'Curated, 5 a day, no links out, feed closes at night.', mode: 'curated', pack: 5, keep: 3, prefs: { order: 'story', filters: false, send: false, profiles: false, quiet: '20:00-07:00' } },
  teen: { label: 'Teen', note: 'Curated, 20 a day, live filter on, closes late at night.', mode: 'curated', pack: 20, keep: 5, prefs: { order: 'story', quiet: '23:00-06:00' } },
  tv: { label: 'Party screen', note: 'Everything, shuffled, moves on every 8 seconds. For a TV or tablet.', mode: 'open', pack: 20, keep: 3, prefs: { order: 'shuffle', autoplay: 8, save: false, ask: false, filters: false, hide: false, send: false, profiles: false } },
};
