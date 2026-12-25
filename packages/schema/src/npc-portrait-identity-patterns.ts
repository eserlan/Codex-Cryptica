export const FILLER_PHRASE_RE =
  /\b(?:placeholder|tbd|lorem ipsum|n\/a|unspecified|generic (?:face|features|appearance|character|person|look)|typical (?:face|features|appearance|character)|standard (?:face|features|appearance|character)|ordinary looking)\b/i;

export const AGE_CONFLICTS: Readonly<Record<string, RegExp>> = {
  child:
    /\b(?:adult|middle-aged|elder|elderly|twenties|20s|thirties|30s|forties|40s|fifties|50s|sixties|60s|seventies|70s|eighties|80s|geriatric)\b|\baged\b(?!\s+(?:about\s+|around\s+|roughly\s+)?(?:1[0-2]|[1-9]|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b)/i,
  teen: /\b(?:child|middle-aged|elder|elderly|thirties|30s|forties|40s|fifties|50s|sixties|60s|seventies|70s|eighties|80s|geriatric)\b|\baged\b(?!\s+(?:about\s+|around\s+|roughly\s+)?(?:1[3-9]|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)\b)/i,
  aged: /\b(?:young|youth|youthful|teen|teenage|adolescent|child|boyish|girlish|twenties|20s|thirties|30s)\b/i,
  young:
    /\b(?:elder|elderly|aged|wizened|middle-aged|fifties|50s|sixties|60s|seventies|70s|eighties|80s|geriatric)\b|(?<!-)\bold\s+(?:man|woman|person|folk|face|skin)\b/i,
  "middle-aged":
    /\b(?:teen|teenage|adolescent|child|twenties|20s|elderly|eighties|80s|nineties|90s|geriatric)\b/i,
  adult:
    /\b(?:child|teen|teenage|adolescent|elderly|seventies|70s|eighties|80s|nineties|90s|geriatric)\b/i,
};

export const PRESENTATION_CONFLICTS: Readonly<Record<string, RegExp>> = {
  female: /\b(?:male|man|masculine man|gentleman|boy)\b/i,
  male: /\b(?:female|woman|feminine woman|lady|girl)\b/i,
  androgynous: /\b(?:male|female|man|woman|masculine man|feminine woman)\b/i,
};

export const PHYSIQUE_CONFLICTS: Readonly<Record<string, RegExp>> = {
  "lean-wiry":
    /\b(?:heavy-set|heavyset|corpulent|portly|rotund|burly|hulking|obese|paunchy|stout)\b/i,
  "heavy-set":
    /\b(?:waifish|gaunt|emaciated|spindly|slight|slender|willowy|scrawny|thin|wiry)\b/i,
  "broad-stocky":
    /\b(?:waifish|spindly|frail|gaunt|slender|willowy|scrawny)\b/i,
  athletic: /\b(?:frail|obese|paunchy|emaciated|corpulent|rotund)\b/i,
};

export const HISTORICAL_TECH_GEAR_RE =
  /\b(?:cybernetic|cyberware|neural|holographic|smartwatch|smartphone|headset|earpiece|datajack|neon|chrome implant|kevlar|tactical vest|hoodie|sneakers|baseball cap|sunglasses|aviators|laser|digital|bluetooth)\b/i;

export const TECH_MEDIEVAL_GEAR_RE =
  /\b(?:chainmail|plate armour|plate armor|wizard hat|spellbook|parchment scroll|doublet|tabard)\b/i;

export const FANTASY_ERA_ANACHRONISM_RE =
  /\b(?:waist[- ]?coats?|frock[- ]?coats?|tail[- ]?coats?|top[- ]?hats?|cravats?|bow[- ]?ties?|neck[- ]?ties?|breast[- ]?pockets?|pince[- ]nez|monocles?|pocket[- ]?watch(?:es)?|fountain[- ]pens?|ball[- ]?points?|pens?|revolvers?|pistols?|rifles?|shotguns?|muskets?|flintlocks?|holster(?:s|ed)?|zipper(?:s|ed)?)\b/i;

export const BEARD_TERMS_RE =
  /\b(?:beard|bearded|goatee|moustache|mustache|muttonchops|full beard|stubble)\b/i;

export const WEAPON_BEARD_RE = /\bbearded\s+(?:axe|halberd|blade)\b/gi;

export const CLEAN_SHAVEN_RE =
  /\b(?:clean[- ]shaven|beardless|smooth[- ]cheeked)\b/i;

export const PUNCTUATION_ARTEFACT_RE = /[.,];|,[.,]|;;|::|\.\s*,|,\s*,/;

export const RAW_AXIS_SLUGS_RE =
  /\b(?:focused-calm|weary-steely|amused-curious|intense-determined|guarded-suspicious|warm-welcoming|cold-appraising|average-build|lean-wiry|broad-stocky|environmental-medium|seated-command|leaning-negotiation|hunched-study|preparing-craft|imposing-stance|side-tinkering|watchful-perch|gesturing-address|crouched-inspecting|arms-behind-back|glancing-over-shoulder|underlit-glow|overcast-soft|warm-ambient|moody-backlit|three-quarter-angle|wry-smile)\b/i;

export const TIGHT_CROP_OUT_OF_FRAME_RE =
  /\bfull[- ]?length\b|\bfull[- ]?figure\b|\bhead[- ]?to[- ]?toe\b|\b(?:bare|furred|hairy|muddy|shod)\s+feet\b|\bboots?\b/i;

export const BOOTS_RE = /\bboots?\b/i;

export const BARE_OR_FURRED_FEET_RE =
  /\b(?:bare|furred|hairy)\s+feet\b|\bbarefoot\b/i;

export const PROMPT_HAIR_BUCKET_PATTERNS: Readonly<Record<string, RegExp>> = {
  black:
    /\b(?:jet[- ]black|ebony[- ]black|raven[- ]black|black hair|raven hair)\b/i,
  blonde: /\b(?:blonde?|platinum[- ]blonde|flaxen hair|golden[- ]blonde)\b/i,
  red: /\b(?:ginger hair|redhead|red[- ]haired|strawberry[- ]blonde|copper hair)\b/i,
  auburn: /\b(?:auburn|reddish[- ]brown hair)\b/i,
  white: /\b(?:snow[- ]white hair|chalk[- ]white hair|pure white hair)\b/i,
  brown: /\b(?:brunette|chestnut hair|brown hair)\b/i,
};

export const PROMPT_COMPLEXION_PALE_RE =
  /\b(?:pale|very pale|porcelain|alabaster|fair[- ]skinned|chalk[- ]white)\b/i;

export const PROMPT_COMPLEXION_DARK_RE =
  /\b(?:dark[- ]brown|deep[- ]brown|rich[- ]brown|mahogany|ebony|obsidian|dark[- ]skinned)\b/i;

export const ANCESTRY_CONFLICTS: Readonly<Record<string, RegExp>> = {
  human:
    /\b(?:pointed ears?|elven ears?|elf ears?|tusks?|orc tusks?|demon(?:ic)? horns?|ram horns?|curved horns?|bull horns?|tiefling|dragonborn|reptilian scales?|draconic scales?|prehensile tail|spade tail)\b/i,
  elf: /\b(?:tusks?|orc tusks?|demon(?:ic)? horns?|ram horns?|dragonborn|reptilian scales?)\b/i,
  "half-elf":
    /\b(?:tusks?|orc tusks?|demon(?:ic)? horns?|ram horns?|dragonborn|reptilian scales?)\b/i,
  dwarf:
    /\b(?:pointed ears?|elven ears?|tusks?|orc tusks?|demon(?:ic)? horns?|reptilian scales?|prehensile tail)\b/i,
  orc: /\b(?:elven ears?|demon(?:ic)? horns?|dragonborn|reptilian scales?)\b/i,
  "half-orc":
    /\b(?:elven ears?|demon(?:ic)? horns?|dragonborn|reptilian scales?)\b/i,
  tiefling: /\b(?:orc tusks?|dragonborn|reptilian scales?|elven ears?)\b/i,
  dragonborn: /\b(?:elven ears?|pointed ears?|orc tusks?)\b/i,
  goliath:
    /\b(?:tusks?|orc tusks?|elven ears?|demon(?:ic)? horns?|dragonborn|reptilian scales?)\b/i,
};

export const COMPLEXION_CONFLICTS: Readonly<Record<string, RegExp>> = {
  pale: /\b(?:dark[- ]brown|deep[- ]brown|rich[- ]brown|mahogany|ebony|obsidian|dark[- ]skinned|very dark)\b/i,
  fair: /\b(?:dark[- ]brown|deep[- ]brown|rich[- ]brown|mahogany|ebony|obsidian|dark[- ]skinned|very dark)\b/i,
  rosy: /\b(?:ebony|obsidian|ashen|pallid|chalk[- ]white)\b/i,
  olive:
    /\b(?:porcelain|alabaster|snow[- ]white|chalk[- ]white|ebony|obsidian)\b/i,
  golden:
    /\b(?:porcelain|alabaster|snow[- ]white|chalk[- ]white|ebony|obsidian)\b/i,
  tan: /\b(?:porcelain|alabaster|snow[- ]white|chalk[- ]white|ebony|obsidian)\b/i,
  "medium-brown":
    /\b(?:pale|very pale|porcelain|alabaster|fair[- ]skinned|chalk[- ]white)\b/i,
  "dark-brown":
    /\b(?:pale|very pale|porcelain|alabaster|fair|fair[- ]skinned|light[- ]skinned|pallid|rosy)\b/i,
  "deep-brown":
    /\b(?:pale|very pale|porcelain|alabaster|fair|fair[- ]skinned|light[- ]skinned|pallid|rosy)\b/i,
  deep: /\b(?:pale|very pale|porcelain|alabaster|fair|fair[- ]skinned|light[- ]skinned|pallid|rosy)\b/i,
  freckled: /\b(?:freckle[- ]free|unfreckled)\b/i,
  weathered: /\b(?:porcelain|alabaster|unblemished baby[- ]smooth)\b/i,
  ashen: /\b(?:rosy|ruddy|sun[- ]tanned|golden[- ]tan)\b/i,
};

export const HAIR_COLOUR_BUCKET_PATTERNS: Readonly<Record<string, RegExp>> = {
  black:
    /\b(?:jet[- ]black|ebony[- ]black|raven[- ]black|black hair|raven hair)\b/i,
  blonde:
    /\b(?:blonde?|platinum|platinum[- ]blonde|flaxen|golden[- ]blonde)\b/i,
  red: /\b(?:ginger|copper|crimson|redhead|red[- ]haired|strawberry[- ]blonde)\b/i,
  auburn: /\b(?:auburn|reddish[- ]brown)\b/i,
  white: /\b(?:snow[- ]white|chalk[- ]white|pure white hair)\b/i,
  brown: /\b(?:brunette|chestnut|brown hair)\b/i,
};

export const HAIR_COLOUR_CONFLICT_BUCKETS: Readonly<
  Record<string, readonly (keyof typeof HAIR_COLOUR_BUCKET_PATTERNS)[]>
> = {
  black: ["blonde", "red", "auburn", "white"],
  "dark-brown": ["blonde", "white"],
  brown: ["black", "blonde", "white"],
  "light-brown": ["black"],
  auburn: ["black", "blonde", "white"],
  red: ["black", "blonde", "white"],
  blonde: ["black", "red", "auburn"],
  "dirty-blonde": ["black", "red"],
  grey: ["black", "blonde", "red", "auburn"],
  silver: ["black", "blonde", "red", "auburn"],
  white: ["black", "red", "auburn", "brown"],
};

export const BALD_SCALP_RE =
  /\b(?:bald|completely bald|shaved head|clean[- ]shaven head|hairless scalp)\b/i;

export const HAIR_TEXTURE_CONFLICTS: Readonly<Record<string, RegExp>> = {
  straight:
    /\b(?:coily|tight coils|afro[- ]textured|tightly curled|ringlets|curly|dreadlocks|locs|bald|shaved head)\b/i,
  wavy: /\b(?:pin[- ]straight|poker[- ]straight|tight coils|afro[- ]textured|bald|shaved head)\b/i,
  curly:
    /\b(?:pin[- ]straight|poker[- ]straight|sleek straight|straight hair|bald|shaved head)\b/i,
  coily:
    /\b(?:pin[- ]straight|poker[- ]straight|sleek straight|straight hair|loose waves|silky straight|bald|shaved head)\b/i,
  braided: /\b(?:unbraided|loose flowing|bald|shaved head)\b/i,
  locs: /\b(?:pin[- ]straight|sleek straight|bald|shaved head)\b/i,
  coarse: /\b(?:bald|shaved head)\b/i,
  fine: /\b(?:bald|shaved head)\b/i,
  cropped:
    /\b(?:waist[- ]length|shoulder[- ]length|flowing locks|long flowing)\b/i,
  bald: /\b(?:long hair|flowing hair|waist[- ]length|shoulder[- ]length|thick braid|curly locks|wavy hair|ponytail|bun)\b/i,
};
