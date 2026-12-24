// Adult things. They're off until someone turns them on, and everything here errs on the careful side:
// a source that's about adult things counts as adult even when its posts aren't marked.

// People who post adult things often say so in words, not labels.
const RACY = /18\s?\+|🔞|\b(nsfw\w*|porn\w*|lewds?|adults? only|xxx|hentai|erotic\w*|kink\w*|fetish\w*|nudes?|nudity|lust\w*|horny|smut|r34|rule ?34|onlyfans|masturb\w*|yiff\w*|ecchi|bdsm|boudoir)\b/iu;
export const racy = text => RACY.test(text);

// Never, whatever the settings: anything sexual about minors, drawn or real. There's no switch for this.
// The first list only has that one meaning, so it goes for every post. The second is for searches and adult posts,
// because people also joke and write news with those words.
const CODED = /\b(lolis?|lolicons?|shotas?|shotacons?|toddlercon)\b|ロリ(?!ータ)|ショタ/iu;
const NEVER = /\b(jail ?bait|pre-?teens?|under-? ?aged?|pa?edo\w*|(child|kiddie|cub) ?porn\w*)\b/iu;
// Next to adult things, words like these are enough to leave something out. That drops some harmless posts too, which is fine.
const YOUNG = /\b(teen(s|y|ie|ies|age\w*|girls?|boys?)?|minors?|kids?|child(ren)?|school ?(girl|boy)\w*|high ?school\w*|(barely|just|freshly) ?(legal|18)|cubs?|(1[0-7]|[1-9]) ?-?(yo|y\/o|years?[ -]?old))\b/iu;
// “No minors” and “minors do not interact” say the opposite.
const KEEP_OUT = /\b(no|not for|block(s|ed|ing)?|ban(s|ned)?|never)\s+(any\s+)?(minors?|kids?|children|teens?)\b|\b(minors?|kids?|children|teens?)\b[\s,:*]*(dni|dnf|do(n’t|n't| not)|please|go away|leave|out|begone|(will|get|are|be)\b[^.!\n]{0,12}(block|ban|not))/giu;
export const coded = text => CODED.test(String(text));
export const never = text => coded(text) || NEVER.test(String(text));
export const tooYoung = text => never(text) || YOUNG.test(String(text).replace(KEEP_OUT, ' '));
