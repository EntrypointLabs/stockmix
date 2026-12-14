export type Stock = {
  symbol: string;
  token: string;
  name: string;
  address: string;
  /** Null when neither Coinbase nor the stock market has a price for it. */
  price: number | null;
  /** The price is the underlying share's latest close, because Coinbase publishes no live one for this token. */
  lastClose?: boolean;
  icon: string | null;
  /** The underlying share's last 90 daily closes as multiples of the latest one, when a price history is available. */
  history?: number[];
};

export type Theme =
  | "robotics"
  | "ai"
  | "chips"
  | "space"
  | "crypto"
  | "ev"
  | "bigtech";

export type Exclusion =
  | "crypto"
  | "social"
  | "oil"
  | "tobacco"
  | "defense"
  | "china"
  | "auto";

type Fit = [score: 1 | 2 | 3, why: string];

type Profile = {
  themes?: Partial<Record<Theme, Fit>>;
  groups?: Exclusion[];
};

export const THEME_LABEL: Record<Theme, string> = {
  robotics: "Robotics",
  ai: "AI",
  chips: "Chips",
  space: "Space",
  crypto: "Crypto",
  ev: "Electric vehicles",
  bigtech: "Big tech",
};

export const EXCLUSION_LABEL: Record<Exclusion, string> = {
  crypto: "crypto",
  social: "social media",
  oil: "oil and gas",
  tobacco: "tobacco",
  defense: "defense",
  china: "China-based companies",
  auto: "carmakers",
};

export const THEME_KEYWORDS: Record<Theme, RegExp> = {
  robotics: /\brobot\w*|\bautomation\b|\bhumanoid\w*/i,
  ai: /\bai\b|artificial intelligence|machine learning/i,
  chips: /\bchips?\b|semiconductor\w*/i,
  space: /\bspace\b|\brockets?\b|\bsatellites?\b/i,
  crypto: /\bcrypto\w*|\bbitcoin\b|\bstablecoin\w*/i,
  ev: /\bevs?\b|electric (vehicle|car)s?/i,
  bigtech: /big tech|magnificent|mega.?cap/i,
};

export const EXCLUSION_KEYWORDS: Record<Exclusion, RegExp> = {
  crypto: /crypto\w*|bitcoin/i,
  social: /social( media)?|ads?\b|advertising/i,
  oil: /\boil\b|\bgas\b|fossil\w*/i,
  tobacco: /tobacco|cigarette\w*/i,
  defense: /defen[cs]e|weapons?|military/i,
  china: /china|chinese/i,
  auto: /car ?makers?|autos?\b|automakers?/i,
};

export const PROFILES: Record<string, Profile> = {
  TSLA: {
    themes: {
      robotics: [3, "Builds the Optimus humanoid and runs a self-driving fleet"],
      ev: [3, "Largest electric carmaker by deliveries"],
      ai: [1, "Trains its own driving models"],
      bigtech: [2, "One of the seven largest US tech companies"],
    },
    groups: ["auto"],
  },
  NVDA: {
    themes: {
      robotics: [3, "Makes the chips and simulation software most robots run on"],
      ai: [3, "Supplies most of the chips used to train AI models"],
      chips: [3, "Largest chip designer by revenue"],
      bigtech: [3, "One of the seven largest US tech companies"],
    },
  },
  GOOGL: {
    themes: {
      robotics: [2, "Owns Waymo robotaxis and DeepMind's robot models"],
      ai: [3, "Builds Gemini and its own AI chips"],
      bigtech: [3, "One of the seven largest US tech companies"],
    },
  },
  AMZN: {
    themes: {
      robotics: [2, "Runs more than a million warehouse robots"],
      ai: [2, "Rents out AI computing through AWS"],
      bigtech: [3, "One of the seven largest US tech companies"],
    },
  },
  INTC: {
    themes: {
      robotics: [1, "Makes processors and vision sensors used in machines"],
      chips: [3, "Designs and manufactures processors"],
      ai: [1, "Makes processors for AI servers"],
    },
  },
  MSFT: {
    themes: {
      ai: [3, "Largest backer of OpenAI and seller of Copilot"],
      bigtech: [3, "One of the seven largest US tech companies"],
    },
  },
  META: {
    themes: {
      ai: [2, "Builds the Llama models and AI glasses"],
      bigtech: [3, "One of the seven largest US tech companies"],
    },
    groups: ["social"],
  },
  AAPL: {
    themes: { bigtech: [3, "One of the seven largest US tech companies"] },
  },
  ANT: { themes: { ai: [3, "Maker of the Claude models"] } },
  SNDK: {
    themes: {
      chips: [2, "Makes flash memory"],
      ai: [1, "Memory supplier to AI data centers"],
    },
  },
  SPCX: { themes: { space: [3, "Launches most of the world's satellites"] } },
  MSTR: {
    themes: { crypto: [3, "Holds more bitcoin than any other company"] },
    groups: ["crypto"],
  },
  CRCL: {
    themes: { crypto: [3, "Issues the USDC stablecoin"] },
    groups: ["crypto"],
  },

  ISRG: { themes: { robotics: [3, "Makes the da Vinci surgical robot"] } },
  SYM: { themes: { robotics: [3, "Builds warehouse robots"] } },
  SERV: { themes: { robotics: [3, "Builds sidewalk delivery robots"] } },
  TER: { themes: { robotics: [2, "Owns Universal Robots"], chips: [1, "Tests chips"] } },
  ROK: { themes: { robotics: [2, "Makes factory automation systems"] } },
  CGNX: { themes: { robotics: [2, "Makes machine vision systems"] } },
  RR: { themes: { robotics: [2, "Builds service robots"] } },
  AUR: { themes: { robotics: [2, "Builds self-driving trucks"] } },
  OUST: { themes: { robotics: [1, "Makes lidar sensors"] } },
  AMD: { themes: { ai: [3, "Makes AI chips"], chips: [3, "Designs processors"] } },
  AVGO: { themes: { ai: [3, "Makes custom AI chips"], chips: [3, "Designs chips"] } },
  PLTR: { themes: { ai: [2, "Sells AI software"] }, groups: ["defense"] },
  CRWV: { themes: { ai: [2, "Rents out AI computing"] } },
  ORCL: { themes: { ai: [2, "Builds AI data centers"] } },
  MU: { themes: { chips: [3, "Makes memory chips"], ai: [1, "Memory supplier"] } },
  QCOM: { themes: { chips: [3, "Designs phone chips"] } },
  ARM: { themes: { chips: [3, "Licenses chip designs"] } },
  SKHY: { themes: { chips: [3, "Makes memory chips"] } },
  MRVL: { themes: { chips: [2, "Designs data center chips"] } },
  AMAT: { themes: { chips: [2, "Makes chip equipment"] } },
  LRCX: { themes: { chips: [2, "Makes chip equipment"] } },
  KLAC: { themes: { chips: [2, "Makes chip inspection tools"] } },
  RKLB: { themes: { space: [3, "Launches small rockets"] } },
  ASTS: { themes: { space: [3, "Builds satellite phone networks"] } },
  LUNR: { themes: { space: [2, "Builds moon landers"] } },
  RDW: { themes: { space: [2, "Builds space hardware"] } },
  PL: { themes: { space: [2, "Runs imaging satellites"] } },
  HOOD: { themes: { crypto: [2, "Runs a crypto and stock brokerage"] }, groups: ["crypto"] },
  MARA: { themes: { crypto: [2, "Mines bitcoin"] }, groups: ["crypto"] },
  RIOT: { themes: { crypto: [2, "Mines bitcoin"] }, groups: ["crypto"] },
  GLXY: { themes: { crypto: [2, "Crypto financial services"] }, groups: ["crypto"] },
  CLSK: { themes: { crypto: [2, "Mines bitcoin"] }, groups: ["crypto"] },
  BMNR: { themes: { crypto: [2, "Holds ether"] }, groups: ["crypto"] },
  RIVN: { themes: { ev: [3, "Makes electric trucks"] }, groups: ["auto"] },
  LCID: { themes: { ev: [3, "Makes electric sedans"] }, groups: ["auto"] },
  NIO: { themes: { ev: [3, "Makes electric cars"] }, groups: ["auto", "china"] },
  LI: { themes: { ev: [3, "Makes electric cars"] }, groups: ["auto", "china"] },
  SNAP: { groups: ["social"] },
  PINS: { groups: ["social"] },
  RDDT: { groups: ["social"] },
  XOM: { groups: ["oil"] },
  CVX: { groups: ["oil"] },
  COP: { groups: ["oil"] },
  PM: { groups: ["tobacco"] },
  NOC: { groups: ["defense"] },
  RTX: { groups: ["defense"] },
  KTOS: { groups: ["defense"] },
  AVAV: { groups: ["defense"] },
  PDD: { groups: ["china"] },
  BIDU: { groups: ["china"] },
  BILI: { groups: ["china"] },
};

/** Companies people ask for by name that have no token on Base. */
export const NOT_ON_BASE: { match: RegExp; name: string; why: string }[] = [
  {
    match: /boston dynamics/i,
    name: "Boston Dynamics",
    why: "Privately held (majority-owned by Hyundai), so there is no share to tokenize",
  },
  { match: /figure( ai)?\b/i, name: "Figure AI", why: "Privately held, no public shares" },
  { match: /openai/i, name: "OpenAI", why: "Privately held, no public shares" },
  { match: /unitree/i, name: "Unitree", why: "Privately held, no public shares" },
  { match: /\babb\b/i, name: "ABB", why: "Listed in Zurich, not tokenized on Base" },
  { match: /fanuc/i, name: "Fanuc", why: "Listed in Tokyo, not tokenized on Base" },
  { match: /hyundai/i, name: "Hyundai", why: "Listed in Seoul, not tokenized on Base" },
];
