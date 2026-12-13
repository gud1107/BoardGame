/**
 * Player look data for the 3D table characters (VrmPerson) —
 * deliberately free of three.js / React so a profile editor, the lobby, or
 * server-side storage can import it without pulling the 3D chunk.
 *
 * Flow:  stored profile JSON ──sanitizeAvatar──▶ AvatarProfile
 *        resolveLook(seat, gameHats, profile) ──▶ PersonLook ──▶ rig
 *
 * - `AvatarProfile` is what a player owns (gender, skin, hair, outfit …).
 *   Hats are NOT part of it: each game's theme dresses its table (코요테 cowboy
 *   hats, 달무티 crowns), and a profile shouldn't break that.
 * - Anything missing or invalid in a profile falls back to the seat default,
 *   so old/partial profiles keep rendering when new fields are added.
 * - Adding an option = append it to the matching list below; the rigs only
 *   ever read `PersonLook`, and unknown hair styles fall back per rig.
 */

export type HatKind = "none" | "cowboy" | "fedora" | "beret" | "cap" | "bowler" | "crown" | "circlet" | "hood" | "helmet";
/** "short" … "spiky" are the original cartoon cuts; the rest are the K-pop idol cuts used by default. */
export type HairStyle = "short" | "long" | "bun" | "spiky" | "straight" | "hush" | "pony" | "comma" | "curtain" | "dandy";
export type PersonGender = "f" | "m";
/** 체격: shoulder width / height / limb thickness of the seated body. */
export type BodyBuild = "petite" | "slim" | "standard" | "broad";
/** 얼굴형: how the lower face tapers from the cheekbones to the chin. */
export type FaceShape = "oval" | "vline" | "round" | "square";
/** 눈매: painted eye shape + the brow line that goes with it. */
export type EyeShape = "round" | "fox" | "puppy" | "sharp";
/** 포인트: a small personal mark on the face. */
export type FaceMark = "none" | "mole" | "freckles" | "lipMole" | "heart" | "star" | "bandage";
/** 아이섀도 바르는 법 (색은 `shadow`). */
export type ShadowStyle = "soft" | "gradient" | "smoky" | "glitter";
/** 아이라인 모양. */
export type LinerStyle = "none" | "wing" | "puppy";
/** 블러셔 위치 (색은 `blush`). */
export type BlushStyle = "apple" | "hangover" | "side";
/** 립 질감 (색은 `lip`). */
export type LipStyle = "blur" | "full" | "gloss";
/**
 * Which VRoid (VRM) body the 3D tables use — files in public/models/vrm. The model
 * fixes the face; hair, outfit and shoes can come from another model of the
 * classic family (`VRM_WARDROBE`), and colours are tinted on top.
 */
export type VrmModel =
  | "pixiv-sample"
  | "three-vrm-girl"
  | "seed-san"
  | "vroid-d"
  | "vroid-d-darkness"
  | "vroid-e"
  | "vroid-f"
  | "vroid-g"
  | "vroid-hair-f"
  | "vroid-shino"
  | "vroid-hair-m"
  | "vroid-fumiriya"
  | "ps-female"
  | "ps-male"
  | "tanis-male"
  | "rb-track"
  | "rb-stripe"
  | "rb-suit-m"
  | "rb-denim"
  | "rb-suit-f"
  | "rb-leather";
/**
 * Photo-real bodies (Microsoft Rocketbox → VRM 1.0). Everything is baked into their textures, so hair / outfit /
 * skin colours, make-up, 눈매 and face shape don't apply; never in the default cast (mixing the two art styles is the player's choice).
 */
export const REALISTIC_MODELS: ReadonlySet<VrmModel> = new Set<VrmModel>(["rb-track", "rb-stripe", "rb-suit-m", "rb-denim", "rb-suit-f", "rb-leather"]);
/** The gender each model reads as (voice pitch, hair-colour list). */
export const VRM_MODEL_GENDER: Record<VrmModel, PersonGender> = {
  "pixiv-sample": "f",
  "three-vrm-girl": "f",
  "seed-san": "m",
  "vroid-d": "f",
  "vroid-d-darkness": "f",
  "vroid-e": "f",
  "vroid-f": "f",
  "vroid-g": "f",
  "vroid-hair-f": "f",
  "vroid-shino": "f",
  "vroid-hair-m": "m",
  "vroid-fumiriya": "m",
  "ps-female": "f",
  "ps-male": "m",
  "tanis-male": "m",
  "rb-track": "m",
  "rb-stripe": "m",
  "rb-suit-m": "m",
  "rb-denim": "f",
  "rb-suit-f": "f",
  "rb-leather": "f",
};
/**
 * The classic VRoid family (VRM 0.x exports sharing one `J_Bip_*` skeleton): their
 * hair, outfit and shoes can be worn by each other. pixiv-sample (VRM 1.0, mirrored
 * axes) and Seed-san (another rig) only ever wear their own. Each entry names what
 * that model contributes when worn by someone else.
 */
export const VRM_WARDROBE: Partial<Record<VrmModel, { hair: string; outfit: string; shoes: string }>> = {
  "three-vrm-girl": { hair: "흑발 생머리", outfit: "반팔 티·반바지", shoes: "흰 스니커즈" },
  "vroid-d": { hair: "남색 단발 헤어핀", outfit: "교복 (빨간 리본)", shoes: "교복 로퍼" },
  "vroid-d-darkness": { hair: "은발 엘프", outfit: "블랙 고스 코트", shoes: "블랙 부츠" },
  "vroid-e": { hair: "밤색 단발", outfit: "크림 원피스", shoes: "메리제인" },
  "vroid-f": { hair: "은발 사이버", outfit: "사이버 수트", shoes: "사이버 부츠" },
  "vroid-g": { hair: "민트·핑크 롱 포니", outfit: "핑크 드레스", shoes: "드레스 슈즈" },
  "vroid-hair-f": { hair: "고양이 귀 트윈테일", outfit: "화이트 재킷", shoes: "화이트 부츠" },
  "vroid-shino": { hair: "남색 생머리", outfit: "교복 (파란 리본)", shoes: "로퍼" },
  "vroid-hair-m": { hair: "흑발 숏컷", outfit: "화이트 후드", shoes: "스니커즈" },
  "vroid-fumiriya": { hair: "주황 투블럭", outfit: "교복 (넥타이)", shoes: "로퍼" },
  // VRoid 1.x base bodies (PerfectSync exports): same J_Bip skeleton and proportions as the classic cast
  "ps-female": { hair: "단발 보브", outfit: "흰 티·반바지", shoes: "흰 운동화" },
  "ps-male": { hair: "기본 숏컷", outfit: "흰 티·반바지", shoes: "흰 운동화" },
};
export type WardrobeSlot = "hair" | "outfit" | "shoes";
/** Models whose hair / top take the look's colours unless told otherwise (`hairDye`/`outfitDye`): the original three, which presets colour-tint, and the plain grey-haired / white-tee VRoid 1.x bases. */
export const DYED_BY_DEFAULT: ReadonlySet<VrmModel> = new Set<VrmModel>(["pixiv-sample", "three-vrm-girl", "seed-san", "ps-female", "ps-male"]);
/**
 * What `model` may wear in each slot: any classic model's hair, and outfits/shoes
 * cut for the same body (men's and women's VRoid bodies differ). Empty for models
 * outside the classic family.
 */
export function wardrobeFor(model: VrmModel): Record<WardrobeSlot, VrmModel[]> {
  if (!VRM_WARDROBE[model]) return { hair: [], outfit: [], shoes: [] };
  const all = Object.keys(VRM_WARDROBE) as VrmModel[];
  const same = all.filter((m) => VRM_MODEL_GENDER[m] === VRM_MODEL_GENDER[model]);
  return { hair: all, outfit: same, shoes: same };
}

export interface PersonLook {
  gender: PersonGender;
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  coat: string;
  shirt: string;
  hat: HatKind;
  hatColor: string;
  beard: boolean;
  glasses: boolean;
  /** Lip tint (K-beauty gradient lip for the women, a natural tone for the men). */
  lip: string;
  build: BodyBuild;
  face: FaceShape;
  eyes: EyeShape;
  mark: FaceMark;
  /** VRM body; unset → chosen from gender and seat (VrmPerson). */
  model?: VrmModel;
  /** Hair / outfit / shoes borrowed from another classic model (`wardrobeFor`); unset → the model's own. */
  hairFrom?: VrmModel;
  outfitFrom?: VrmModel;
  shoesFrom?: VrmModel;
  /**
   * Tint the hair / the top with `hair` / `coat`. Unset: on for the original three
   * models (their presets are colour-tinted), off for the classic family, whose
   * hand-painted colours are the point.
   */
  hairDye?: boolean;
  outfitDye?: boolean;
  /**
   * Make-up on the VRoid face (VrmPerson paints it onto the face texture, which every
   * VRoid export lays out the same way): coloured lenses, blusher, eyeshadow. Unset = none.
   * `lip`, `mark` and `eyes` (눈매 → face morphs + eye size) and `face` (head width) apply too.
   */
  iris?: string;
  blush?: string;
  shadow?: string;
  /** How the make-up goes on (unset = the first of each list: soft shadow, no liner, apple blush, blurred lip, no highlighter). */
  shadowStyle?: ShadowStyle;
  liner?: LinerStyle;
  blushStyle?: BlushStyle;
  lipStyle?: LipStyle;
  glow?: boolean;
  /**
   * A team kit a game dresses the character in (never from a profile): the top takes `coat`
   * and the bottoms / shoes these colours, each over a grey-lifted copy of its texture so any
   * colour reads (a navy skirt can still turn into white uniform pants).
   */
  kit?: { pants: string; shoes: string };
}

/** The part of a look a player can choose in their profile (+ which preset it started from, for the list's highlight). */
export type AvatarProfile = Partial<Pick<PersonLook, "gender" | "skin" | "hair" | "hairStyle" | "coat" | "shirt" | "glasses" | "lip" | "build" | "face" | "eyes" | "mark" | "model" | "hairFrom" | "outfitFrom" | "shoesFrom" | "hairDye" | "outfitDye" | "iris" | "blush" | "shadow" | "shadowStyle" | "liner" | "blushStyle" | "lipStyle" | "glow">> & { presetId?: string };

/** Bump when the stored shape changes incompatibly; sanitizeAvatar can then migrate by version. */
export const AVATAR_VERSION = 1;

interface Option<T> {
  id: T;
  label: string;
}
const opt = <T,>(id: T, label: string): Option<T> => ({ id, label });

/**
 * Every choosable value, with Korean labels for a future profile editor.
 * Defaults are drawn from these same lists, so the editor and the tables never disagree.
 */
export const AVATAR_OPTIONS = {
  gender: [opt<PersonGender>("f", "여자"), opt<PersonGender>("m", "남자")],
  model: [
    opt<VrmModel>("pixiv-sample", "갈색 긴 머리"),
    opt<VrmModel>("three-vrm-girl", "흑발 생머리"),
    opt<VrmModel>("vroid-d", "남색 단발 교복"),
    opt<VrmModel>("vroid-shino", "남색 생머리 교복"),
    opt<VrmModel>("vroid-e", "밤색 단발 꼬마"),
    opt<VrmModel>("vroid-g", "민트·핑크 공주"),
    opt<VrmModel>("vroid-hair-f", "고양이 귀 트윈테일"),
    opt<VrmModel>("vroid-f", "은발 사이버"),
    opt<VrmModel>("vroid-d-darkness", "은발 다크 엘프"),
    opt<VrmModel>("seed-san", "짧은 흑발 탐험가"),
    opt<VrmModel>("vroid-hair-m", "흑발 후드 소년"),
    opt<VrmModel>("vroid-fumiriya", "주황 머리 교복"),
    opt<VrmModel>("ps-female", "단발 보브 (염색 자유)"),
    opt<VrmModel>("ps-male", "기본 숏컷 (염색 자유)"),
    opt<VrmModel>("tanis-male", "갈색 머리 빨간 후드"),
    opt<VrmModel>("rb-track", "트랙재킷 (실사)"),
    opt<VrmModel>("rb-stripe", "줄무늬 티 (실사)"),
    opt<VrmModel>("rb-suit-m", "남성 정장 (실사)"),
    opt<VrmModel>("rb-denim", "티셔츠·청바지 (실사)"),
    opt<VrmModel>("rb-suit-f", "여성 정장 (실사)"),
    opt<VrmModel>("rb-leather", "가죽재킷 (실사)"),
  ],
  // K-pop idol cast: fair-to-warm East Asian skin
  skin: [opt("#fbe4d5", "밝은 톤"), opt("#f6d9c4", "핑크 톤"), opt("#f2cfb5", "웜 톤"), opt("#f9ddca", "아이보리"), opt("#ecc6a8", "건강한 톤"), opt("#f4d6c0", "내추럴")],
  // mostly natural black/brown with the odd idol dye
  hairF: [opt("#16110f", "흑발"), opt("#2a1c16", "자연 흑갈색"), opt("#4a3022", "다크 브라운"), opt("#7a5640", "밀크티 브라운"), opt("#d7b48c", "애쉬 블론드"), opt("#b8707e", "로즈 핑크"), opt("#5e3c2c", "초코 브라운")],
  hairM: [opt("#121010", "흑발"), opt("#1e1714", "자연 흑갈색"), opt("#3a2a22", "다크 브라운"), opt("#5a4c48", "애쉬 브라운"), opt("#d9d6de", "플래티넘 실버"), opt("#2a3148", "블루 블랙"), opt("#6b4a3a", "카키 브라운")],
  hairStyle: [
    opt<HairStyle>("straight", "긴 생머리 + 시스루뱅"),
    opt<HairStyle>("hush", "허쉬컷"),
    opt<HairStyle>("pony", "하이 포니테일"),
    opt<HairStyle>("comma", "쉼표머리"),
    opt<HairStyle>("curtain", "가르마펌"),
    opt<HairStyle>("dandy", "댄디컷"),
  ],
  coat: [opt("#1c1c22", "블랙"), opt("#ece4d6", "크림"), opt("#2b3a5c", "네이비"), opt("#b9a6d6", "라벤더"), opt("#8fb6d9", "스카이"), opt("#7a2238", "버건디"), opt("#c9b28f", "베이지"), opt("#3a3a40", "차콜"), opt("#9fc8b4", "민트"), opt("#e7b7c4", "베이비 핑크")],
  shirt: [opt("#ffffff", "화이트"), opt("#f5f0e6", "아이보리"), opt("#e8eef8", "연하늘"), opt("#fdf1f4", "연분홍"), opt("#1f1f24", "블랙"), opt("#eeeae2", "오트밀")],
  build: [opt<BodyBuild>("petite", "아담한"), opt<BodyBuild>("slim", "슬림"), opt<BodyBuild>("standard", "보통"), opt<BodyBuild>("broad", "어깨 넓은")],
  face: [opt<FaceShape>("oval", "계란형"), opt<FaceShape>("vline", "V라인"), opt<FaceShape>("round", "동글동글"), opt<FaceShape>("square", "각진 턱선")],
  eyes: [opt<EyeShape>("round", "동그란 사슴눈"), opt<EyeShape>("fox", "올라간 여우눈"), opt<EyeShape>("puppy", "처진 강아지눈"), opt<EyeShape>("sharp", "날카로운 무쌍")],
  mark: [opt<FaceMark>("none", "없음"), opt<FaceMark>("mole", "눈밑 점"), opt<FaceMark>("lipMole", "입가 점"), opt<FaceMark>("freckles", "주근깨"), opt<FaceMark>("heart", "하트 스티커"), opt<FaceMark>("star", "별 스티커"), opt<FaceMark>("bandage", "콧등 밴드")],
  shadowStyle: [opt<ShadowStyle>("soft", "은은하게"), opt<ShadowStyle>("gradient", "그라데이션"), opt<ShadowStyle>("smoky", "스모키"), opt<ShadowStyle>("glitter", "애교살 글리터")],
  liner: [opt<LinerStyle>("none", "없음"), opt<LinerStyle>("wing", "고양이 라인"), opt<LinerStyle>("puppy", "강아지 라인")],
  blushStyle: [opt<BlushStyle>("apple", "볼 중앙"), opt<BlushStyle>("hangover", "숙취 (눈밑·콧등)"), opt<BlushStyle>("side", "광대 사선")],
  lipStyle: [opt<LipStyle>("blur", "블러 립"), opt<LipStyle>("full", "풀 립"), opt<LipStyle>("gloss", "글로시")],
  // make-up VrmPerson paints on the face; each list is the profile's choices after "없음 / 원래 눈"
  iris: [opt("#4a3226", "다크 브라운"), opt("#8a6038", "헤이즐"), opt("#8a929e", "그레이"), opt("#4f86d0", "블루"), opt("#5aa070", "그린"), opt("#9070d0", "바이올렛"), opt("#c84858", "레드"), opt("#d0a040", "골드")],
  blush: [opt("#f59a86", "피치"), opt("#f283a4", "핑크"), opt("#ee7a68", "코랄"), opt("#d26c8c", "로즈"), opt("#c69ad8", "라벤더"), opt("#f2a46e", "오렌지")],
  shadow: [opt("#a06a4c", "브라운"), opt("#e0849e", "핑크"), opt("#e8945a", "오렌지"), opt("#9474c4", "퍼플"), opt("#4a3e48", "스모키"), opt("#c9a24a", "골드"), opt("#a0463c", "레드 브라운"), opt("#5a7ec8", "블루")],
  lip: [opt("#e05a6e", "로즈"), opt("#d8485e", "체리"), opt("#e8766e", "코랄"), opt("#c94a62", "말린 장미"), opt("#ef8a84", "피치"), opt("#d4607a", "핑크"), opt("#c27a6e", "내추럴"), opt("#c98a7a", "누드 베이지"), opt("#8e3a5a", "플럼"), opt("#e2553a", "오렌지 레드")],
} as const;

type WardrobeKey = "hairFrom" | "outfitFrom" | "shoesFrom" | "hairDye" | "outfitDye" | "iris" | "blush" | "shadow" | "shadowStyle" | "liner" | "blushStyle" | "lipStyle" | "glow";

export interface CharacterPreset {
  id: string;
  /** Fictional stage name — never a real idol. */
  name: string;
  /** One-line concept shown under the card. */
  concept: string;
  look: Required<Omit<AvatarProfile, "presetId" | WardrobeKey>> & Pick<AvatarProfile, WardrobeKey>;
}

const preset = (id: string, name: string, concept: string, look: CharacterPreset["look"]): CharacterPreset => ({ id, name, concept, look });

/**
 * The ready-made cast shown as a list in the profile (프로필 → 캐릭터 선택).
 * Any number of players may pick the same one — the tables never require
 * unique looks. To add a character, append here (ids must stay stable:
 * they're stored in profiles).
 */
export const CHARACTER_PRESETS: readonly CharacterPreset[] = [
  // each concept names what the table actually shows (VRoid hair/outfit, 눈매, lens, make-up);
  // presets sharing a model must differ in 눈매 and make-up so they don't read as one face
  preset("haerin", "하린", "흑발 생머리 · 사슴눈 · 핑크 볼터치", { gender: "f", skin: "#fbe4d5", hair: "#16110f", hairStyle: "straight", coat: "#ece4d6", shirt: "#ffffff", glasses: false, lip: "#e05a6e", build: "slim", face: "oval", eyes: "round", mark: "none", model: "three-vrm-girl", iris: "#4a3226", blush: "#f283a4" }),
  preset("yuna", "유나", "다크 브라운 · 여우눈 · 스모키 메이크업", { gender: "f", skin: "#f6d9c4", hair: "#4a3022", hairStyle: "hush", coat: "#1c1c22", shirt: "#1f1f24", glasses: false, lip: "#d8485e", build: "standard", face: "vline", eyes: "fox", mark: "mole", model: "pixiv-sample", iris: "#8a929e", shadow: "#4a3e48" }),
  preset("sia", "시아", "핑크 헤어 · 강아지눈 · 주근깨", { gender: "f", skin: "#f9ddca", hair: "#b8707e", hairStyle: "pony", coat: "#e7b7c4", shirt: "#fdf1f4", glasses: false, lip: "#ef8a84", build: "petite", face: "round", eyes: "puppy", mark: "freckles", model: "pixiv-sample", iris: "#9070d0", blush: "#f59a86" }),
  preset("chaewon", "채원", "애쉬 블론드 · 무쌍 · 블루 렌즈", { gender: "f", skin: "#fbe4d5", hair: "#d7b48c", hairStyle: "straight", coat: "#2b3a5c", shirt: "#e8eef8", glasses: false, lip: "#d4607a", build: "slim", face: "vline", eyes: "sharp", mark: "mole", model: "three-vrm-girl", iris: "#4f86d0" }),
  preset("minji", "민지", "밀크티 브라운 · 오렌지 섀도", { gender: "f", skin: "#f2cfb5", hair: "#7a5640", hairStyle: "hush", coat: "#b9a6d6", shirt: "#ffffff", glasses: false, lip: "#e8766e", build: "standard", face: "oval", eyes: "round", mark: "none", model: "pixiv-sample", iris: "#8a6038", blush: "#ee7a68", shadow: "#e8945a" }),
  preset("seoa", "서아", "흑발 · 레드 렌즈 · 블랙 고스 코트", { gender: "f", skin: "#ecc6a8", hair: "#2a1c16", hairStyle: "pony", coat: "#7a2238", shirt: "#f5f0e6", glasses: false, lip: "#c94a62", build: "broad", face: "square", eyes: "fox", mark: "none", model: "three-vrm-girl", outfitFrom: "vroid-d-darkness", shoesFrom: "vroid-d-darkness", iris: "#c84858", shadow: "#9474c4" }),
  preset("doyoon", "도윤", "흑발 · 올라간 눈매 · 그레이 렌즈", { gender: "m", skin: "#f6d9c4", hair: "#121010", hairStyle: "comma", coat: "#1c1c22", shirt: "#ffffff", glasses: false, lip: "#c27a6e", build: "slim", face: "vline", eyes: "fox", mark: "none", model: "seed-san", iris: "#8a929e" }),
  preset("jun", "준", "플래티넘 실버 · 나른한 눈 · 레드 렌즈", { gender: "m", skin: "#fbe4d5", hair: "#d9d6de", hairStyle: "curtain", coat: "#ece4d6", shirt: "#1f1f24", glasses: false, lip: "#c27a6e", build: "standard", face: "oval", eyes: "sharp", mark: "mole", model: "seed-san", iris: "#c84858" }),
  preset("taeo", "태오", "다크 브라운 · 순한 팔자 눈썹 · 골드 눈", { gender: "m", skin: "#f2cfb5", hair: "#3a2a22", hairStyle: "dandy", coat: "#2b3a5c", shirt: "#e8eef8", glasses: false, lip: "#c27a6e", build: "broad", face: "square", eyes: "puppy", mark: "none", model: "seed-san" }),
  preset("hyun", "현", "흑발 교복 · 그레이 렌즈", { gender: "m", skin: "#f4d6c0", hair: "#1e1714", hairStyle: "comma", coat: "#c9b28f", shirt: "#ffffff", glasses: false, lip: "#c27a6e", build: "standard", face: "round", eyes: "round", mark: "none", model: "vroid-fumiriya", hairFrom: "vroid-hair-m", iris: "#8a929e" }),
  preset("riku", "리쿠", "블루블랙 · 큰 눈동자 · 블루 렌즈", { gender: "m", skin: "#f9ddca", hair: "#2a3148", hairStyle: "curtain", coat: "#8fb6d9", shirt: "#eeeae2", glasses: false, lip: "#c27a6e", build: "broad", face: "round", eyes: "round", mark: "none", model: "seed-san", iris: "#4f86d0" }),
  preset("ian", "이안", "주황 투블럭 후드 · 그린 렌즈 · 주근깨", { gender: "m", skin: "#ecc6a8", hair: "#5a4c48", hairStyle: "dandy", coat: "#9fc8b4", shirt: "#ffffff", glasses: false, lip: "#c27a6e", build: "petite", face: "vline", eyes: "puppy", mark: "freckles", model: "vroid-hair-m", hairFrom: "vroid-fumiriya", iris: "#5aa070" }),
  // the classic VRoid cast: their own hand-painted hair and outfit colours (no dye)
  preset("danbi", "단비", "남색 단발 교복 · 그린 렌즈", { gender: "f", skin: "#fbe4d5", hair: "#16110f", hairStyle: "straight", coat: "#2b3a5c", shirt: "#ffffff", glasses: false, lip: "#d4607a", build: "petite", face: "oval", eyes: "puppy", mark: "none", model: "vroid-d", iris: "#5aa070", blush: "#f283a4" }),
  preset("sua", "수아", "남색 생머리 교복 · 여우눈 · 눈밑 점", { gender: "f", skin: "#fbe4d5", hair: "#16110f", hairStyle: "straight", coat: "#2b3a5c", shirt: "#ffffff", glasses: false, lip: "#c94a62", build: "slim", face: "oval", eyes: "fox", mark: "mole", model: "vroid-shino", iris: "#8a929e", shadow: "#a06a4c" }),
  preset("bomi", "보미", "밤색 단발 원피스 · 주근깨 · 피치 볼터치", { gender: "f", skin: "#f9ddca", hair: "#5e3c2c", hairStyle: "straight", coat: "#ece4d6", shirt: "#ffffff", glasses: false, lip: "#ef8a84", build: "petite", face: "round", eyes: "round", mark: "freckles", model: "vroid-e", blush: "#f59a86" }),
  preset("ella", "엘라", "민트·핑크 포니 · 핑크 섀도", { gender: "f", skin: "#fbe4d5", hair: "#d7b48c", hairStyle: "pony", coat: "#e7b7c4", shirt: "#fdf1f4", glasses: false, lip: "#e8766e", build: "slim", face: "vline", eyes: "puppy", mark: "none", model: "vroid-g", iris: "#9070d0", blush: "#f283a4", shadow: "#e0849e" }),
  preset("nabi", "나비", "고양이 귀 트윈테일 · 골드 렌즈", { gender: "f", skin: "#f6d9c4", hair: "#16110f", hairStyle: "pony", coat: "#ece4d6", shirt: "#ffffff", glasses: false, lip: "#d8485e", build: "petite", face: "vline", eyes: "fox", mark: "none", model: "vroid-hair-f", iris: "#d0a040", shadow: "#e8945a" }),
  preset("vita", "비타", "은발 사이버 수트 · 블루 렌즈", { gender: "f", skin: "#fbe4d5", hair: "#d9d6de", hairStyle: "hush", coat: "#8fb6d9", shirt: "#1f1f24", glasses: false, lip: "#d4607a", build: "standard", face: "square", eyes: "sharp", mark: "none", model: "vroid-f", iris: "#4f86d0", shadow: "#9474c4" }),
  preset("ria", "리아", "은발 다크 엘프 · 레드 렌즈 · 스모키", { gender: "f", skin: "#fbe4d5", hair: "#d9d6de", hairStyle: "straight", coat: "#1c1c22", shirt: "#1f1f24", glasses: false, lip: "#c94a62", build: "slim", face: "square", eyes: "fox", mark: "mole", model: "vroid-d-darkness", iris: "#c84858", shadow: "#4a3e48" }),
  preset("geonu", "건우", "흑발 후드 · 무쌍 · 블루 렌즈", { gender: "m", skin: "#f6d9c4", hair: "#121010", hairStyle: "comma", coat: "#ece4d6", shirt: "#ffffff", glasses: false, lip: "#c27a6e", build: "slim", face: "oval", eyes: "sharp", mark: "none", model: "vroid-hair-m", iris: "#4f86d0" }),
  preset("haechan", "해찬", "주황 투블럭 교복 · 골드 렌즈 · 눈밑 점", { gender: "m", skin: "#f9ddca", hair: "#6b4a3a", hairStyle: "dandy", coat: "#2b3a5c", shirt: "#ffffff", glasses: false, lip: "#c27a6e", build: "standard", face: "square", eyes: "fox", mark: "mole", model: "vroid-fumiriya", iris: "#d0a040" }),
  // 2026-11-08: the VRoid 1.x bases (dyed freely) + TanisJr, and the make-up styles (섀도 바르는 법 · 아이라인 · 블러셔 위치 · 립 질감 · 하이라이터 · 스티커)
  preset("dahye", "다혜", "밀크티 보브 · 고양이 라인 · 글로시 오렌지 립", { gender: "f", skin: "#f6d9c4", hair: "#7a5640", hairStyle: "hush", coat: "#ece4d6", shirt: "#ffffff", glasses: false, lip: "#e2553a", build: "slim", face: "vline", eyes: "fox", mark: "none", model: "ps-female", hairDye: true, outfitDye: true, iris: "#8a6038", shadow: "#a06a4c", shadowStyle: "gradient", liner: "wing", lipStyle: "gloss", glow: true }),
  preset("yeseul", "예슬", "로즈 핑크 보브 · 애교살 글리터 · 숙취 블러셔 · 하트", { gender: "f", skin: "#fbe4d5", hair: "#b8707e", hairStyle: "straight", coat: "#e7b7c4", shirt: "#fdf1f4", glasses: false, lip: "#e05a6e", build: "petite", face: "square", eyes: "puppy", mark: "heart", model: "ps-female", hairDye: true, outfitDye: true, iris: "#9070d0", shadow: "#e0849e", shadowStyle: "glitter", blush: "#f283a4", blushStyle: "hangover" }),
  preset("rin", "린", "남색 생머리 교복 · 퍼플 스모키 · 강아지 라인 · 플럼 립", { gender: "f", skin: "#fbe4d5", hair: "#16110f", hairStyle: "straight", coat: "#2b3a5c", shirt: "#ffffff", glasses: false, lip: "#8e3a5a", build: "slim", face: "oval", eyes: "sharp", mark: "lipMole", model: "vroid-shino", iris: "#8a929e", shadow: "#9474c4", shadowStyle: "smoky", liner: "puppy", blush: "#c69ad8", blushStyle: "side", lipStyle: "full" }),
  preset("siwoo", "시우", "플래티넘 숏컷 · 무쌍 · 콧등 밴드", { gender: "m", skin: "#f6d9c4", hair: "#d9d6de", hairStyle: "comma", coat: "#1c1c22", shirt: "#ffffff", glasses: false, lip: "#c27a6e", build: "slim", face: "vline", eyes: "sharp", mark: "bandage", model: "ps-male", hairDye: true, outfitDye: true, iris: "#4f86d0" }),
  preset("kangmin", "강민", "갈색 머리 빨간 후드 · 골드 렌즈 · 하이라이터", { gender: "m", skin: "#f2cfb5", hair: "#3a2a22", hairStyle: "dandy", coat: "#7a2238", shirt: "#ffffff", glasses: false, lip: "#c27a6e", build: "standard", face: "oval", eyes: "round", mark: "none", model: "tanis-male", iris: "#d0a040", glow: true }),
  // photo-real cast (Microsoft Rocketbox, `REALISTIC_MODELS`): the model is the whole look — colours and
  // make-up don't apply, so the fields below only feed the card tint and the per-preset signature tests
  preset("jaehoon", "재훈", "실사풍 · 빨간 트랙재킷", { gender: "m", skin: "#ecc6a8", hair: "#121010", hairStyle: "comma", coat: "#7a2238", shirt: "#ffffff", glasses: false, lip: "#c27a6e", build: "broad", face: "oval", eyes: "sharp", mark: "none", model: "rb-track" }),
  preset("minseok", "민석", "실사풍 · 줄무늬 티·반바지", { gender: "m", skin: "#f2cfb5", hair: "#3a2a22", hairStyle: "comma", coat: "#c9b28f", shirt: "#ffffff", glasses: false, lip: "#c27a6e", build: "standard", face: "round", eyes: "sharp", mark: "none", model: "rb-stripe" }),
  preset("taejun", "태준", "실사풍 · 검은 정장·빨간 넥타이", { gender: "m", skin: "#f2cfb5", hair: "#121010", hairStyle: "comma", coat: "#1c1c22", shirt: "#ffffff", glasses: false, lip: "#c27a6e", build: "broad", face: "vline", eyes: "round", mark: "none", model: "rb-suit-m" }),
  preset("seoyeon", "서연", "실사풍 · 회색 티·청바지", { gender: "f", skin: "#f2cfb5", hair: "#2a1c16", hairStyle: "straight", coat: "#8fb6d9", shirt: "#ffffff", glasses: false, lip: "#c27a6e", build: "broad", face: "oval", eyes: "fox", mark: "none", model: "rb-denim" }),
  preset("naomi", "나오미", "실사풍 · 올림머리 정장", { gender: "f", skin: "#ecc6a8", hair: "#16110f", hairStyle: "straight", coat: "#2b3a5c", shirt: "#ffffff", glasses: false, lip: "#c27a6e", build: "standard", face: "oval", eyes: "puppy", mark: "none", model: "rb-suit-f" }),
  preset("claire", "클레어", "실사풍 · 금발 번헤어·가죽재킷", { gender: "f", skin: "#fbe4d5", hair: "#d7b48c", hairStyle: "straight", coat: "#7a5640", shirt: "#ffffff", glasses: false, lip: "#c27a6e", build: "broad", face: "round", eyes: "fox", mark: "none", model: "rb-leather" }),
];

const STYLES_F: HairStyle[] = ["straight", "hush", "pony"];
const STYLES_M: HairStyle[] = ["comma", "curtain", "dandy"];
const ids = <T,>(list: readonly Option<T>[]) => list.map((o) => o.id);

/**
 * A stable, varied default look per seat: pretty K-pop women and handsome
 * K-pop men alternating around the table. `hats` restricts the hat pool
 * (e.g. the 코요테 desert table wants cowboy hats, the 라이어 room none).
 */
export function defaultLook(seat: number, hats: readonly HatKind[] = ["none"]): PersonLook {
  const h = (k: number) => Math.abs(Math.floor(Math.sin(seat * 91.7 + k * 13.3) * 10000));
  const gender: PersonGender = seat % 2 === 0 ? "f" : "m";
  const f = gender === "f";
  const pair = Math.floor(seat / 2);
  const hairs = ids(f ? AVATAR_OPTIONS.hairF : AVATAR_OPTIONS.hairM);
  const skins = ids(AVATAR_OPTIONS.skin);
  const coats = ids(AVATAR_OPTIONS.coat);
  const shirts = ids(AVATAR_OPTIONS.shirt);
  const lips = ids(AVATAR_OPTIONS.lip).slice(0, 6);
  return {
    gender,
    skin: skins[h(1) % skins.length],
    hair: hairs[(pair * 3 + (f ? 1 : 2)) % hairs.length],
    hairStyle: (f ? STYLES_F : STYLES_M)[pair % 3],
    coat: coats[seat % coats.length],
    shirt: shirts[h(4) % shirts.length],
    hat: hats[seat % hats.length],
    hatColor: ["#5b3a1e", "#2b2118", "#8b5a2b", "#3a2a1a", "#6b4423"][h(5) % 5],
    beard: false,
    glasses: !f && seat % 5 === 3,
    lip: f ? lips[h(6) % lips.length] : "#c27a6e",
    build: (f ? (["slim", "petite", "standard"] as const) : (["standard", "broad", "slim"] as const))[h(7) % 3],
    face: ids(AVATAR_OPTIONS.face)[h(8) % 4],
    eyes: ids(AVATAR_OPTIONS.eyes)[(seat + h(9)) % 4],
    mark: h(10) % 5 === 0 ? "mole" : "none",
  };
}

const HEX = /^#[0-9a-f]{6}$/i;
const ALL_STYLES: readonly HairStyle[] = ["short", "long", "bun", "spiky", ...ids(AVATAR_OPTIONS.hairStyle)];

/**
 * Keep only valid fields of an untrusted stored profile (DB row, localStorage, another
 * client's broadcast). Colours may be any #rrggbb so a future custom picker works;
 * enums must be known values. Returns {} for anything unusable.
 */
export function sanitizeAvatar(raw: unknown): AvatarProfile {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  const out: AvatarProfile = {};
  if (r.gender === "f" || r.gender === "m") out.gender = r.gender;
  for (const k of ["skin", "hair", "coat", "shirt", "lip"] as const) {
    const v = r[k];
    if (typeof v === "string" && HEX.test(v)) out[k] = v.toLowerCase();
  }
  if (typeof r.hairStyle === "string" && (ALL_STYLES as readonly string[]).includes(r.hairStyle)) out.hairStyle = r.hairStyle as HairStyle;
  if (typeof r.glasses === "boolean") out.glasses = r.glasses;
  for (const k of ["build", "face", "eyes", "mark", "shadowStyle", "liner", "blushStyle", "lipStyle"] as const) {
    const v = r[k];
    if (typeof v === "string" && (ids(AVATAR_OPTIONS[k]) as readonly string[]).includes(v)) (out as Record<string, string>)[k] = v;
  }
  const isModel = (v: unknown): v is VrmModel => typeof v === "string" && (ids(AVATAR_OPTIONS.model) as readonly string[]).includes(v);
  if (isModel(r.model)) out.model = r.model;
  for (const k of ["hairFrom", "outfitFrom", "shoesFrom"] as const) if (isModel(r[k]) && VRM_WARDROBE[r[k] as VrmModel]) out[k] = r[k] as VrmModel;
  for (const k of ["hairDye", "outfitDye", "glow"] as const) if (typeof r[k] === "boolean") out[k] = r[k] as boolean;
  for (const k of ["iris", "blush", "shadow"] as const) {
    const v = r[k];
    if (typeof v === "string" && HEX.test(v)) out[k] = v.toLowerCase();
  }
  if (typeof r.presetId === "string" && CHARACTER_PRESETS.some((c) => c.id === r.presetId)) out.presetId = r.presetId;
  return out;
}

/**
 * The look a seat actually renders: seat default (with the game's hats) overlaid
 * with the player's profile, if any. When a profile switches gender without
 * choosing a cut or lip, the seat default's ones for that gender are used so a
 * man doesn't inherit the seat's ponytail and lipstick.
 */
export function resolveLook(seat: number, hats?: readonly HatKind[], profile?: unknown): PersonLook {
  const base = defaultLook(seat, hats);
  const p = sanitizeAvatar(profile);
  // a chosen VRM body decides how the character reads (older profiles may lack gender)
  if (p.model && !p.gender) p.gender = VRM_MODEL_GENDER[p.model];
  // borrowed parts only where they fit this body (a stale pick after a body change is dropped)
  if (p.model) {
    const w = wardrobeFor(p.model);
    if (p.hairFrom && !w.hair.includes(p.hairFrom)) delete p.hairFrom;
    if (p.outfitFrom && !w.outfit.includes(p.outfitFrom)) delete p.outfitFrom;
    if (p.shoesFrom && !w.shoes.includes(p.shoesFrom)) delete p.shoesFrom;
  } else {
    delete p.hairFrom;
    delete p.outfitFrom;
    delete p.shoesFrom;
  }
  if (p.gender && p.gender !== base.gender) {
    const other = defaultLook(seat + 1, hats);
    base.hairStyle = other.hairStyle;
    base.lip = other.lip;
    base.hair = other.hair;
    base.build = other.build;
  }
  delete p.presetId;
  return { ...base, ...p };
}
