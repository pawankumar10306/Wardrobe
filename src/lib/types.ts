export type ItemCategory = 'top' | 'bottom' | 'footwear' | 'layer';
export type ItemStatus = 'owned' | 'wishlist' | 'archived';
export type ActiveImage = 'original' | 'neat';
export type Undertone = 'warm' | 'cool' | 'neutral';
export type LightingQuality = 'good' | 'mixed' | 'poor';
export type Occasion = 'casual' | 'smart_casual' | 'formal' | 'ethnic' | 'sporty';
export type Season = 'summer' | 'monsoon' | 'winter' | 'all_season';
export type Pattern = 'solid' | 'striped' | 'checked' | 'printed' | 'textured';

export interface UndertoneScores {
  warm: number;
  cool: number;
  neutral: number;
  sample_count: number;
}

export interface UserProfile {
  id: 'default';
  height_cm: number;
  weight_kg: number;
  waist_size: number;
  target_inseam: number;
  chest_in?: number | null;
  shoulder_in?: number | null;
  shirt_size?: string | null;
  shoe_size_uk?: number | null;
  preferred_fits: string[];
  avoid_fits: string[];
  undertone_scores: UndertoneScores;
  color_affinity: Record<string, number>;
  monthly_budget: number;
  updated_at?: string;
}

export interface WardrobeItem {
  id: string;
  name: string;
  category: ItemCategory;
  sub_category: string;
  color: string;
  secondary_colors?: string[];
  hex_color?: string | null;
  pattern?: string | null;
  fabric?: string | null;
  season?: string[];
  fit?: string | null;
  rise?: string | null;
  inseam_in?: number | null;
  is_hemmed?: boolean;
  brand?: string | null;
  size?: string | null;
  purchase_date?: string | null;
  notes?: string | null;
  occasion: string[];
  image_url?: string | null;
  original_image_url?: string | null;
  neat_image_url?: string | null;
  storage_path?: string | null;
  neat_storage_path?: string | null;
  active_image?: ActiveImage;
  source_url?: string | null;
  price?: number | null;
  times_worn?: number;
  last_worn_at?: string | null;
  status: ItemStatus;
  created_at: string;
  pending_sync?: boolean;
}

export interface SavedOutfit {
  id: string;
  name?: string | null;
  top_id?: string | null;
  bottom_id?: string | null;
  layer_id?: string | null;
  footwear_id?: string | null;
  occasion?: string | null;
  favorite: boolean;
  times_worn: number;
  last_worn_at?: string | null;
  created_at: string;
}

export interface CheckInLog {
  id: string;
  detected_undertone: Undertone;
  confidence: number;
  lighting_quality: LightingQuality;
  detected_colors: string[];
  white_balance_note?: string | null;
  created_at: string;
}

export interface CheckInAnalysisResult {
  detected_undertone: Undertone;
  confidence: number;
  lighting_quality: LightingQuality;
  detected_colors: string[];
  hex_color?: string | null;
  white_balance_note: string;
}

export interface ScrapedProduct {
  ok: boolean;
  reason?: string;
  source_url: string;
  merchant: 'myntra' | 'ajio' | 'zudio' | 'amazon' | 'other';
  name: string;
  image_url: string | null;
  color: string | null;
  hex_color?: string | null;
  fit: string | null;
  rise: string | null;
  inseam_in: number | null;
  price: number | null;
  category: ItemCategory;
  sub_category: string;
  occasion?: string[];
  needs_manual_input: boolean;
  note?: string;
}

export interface TaggedItemDraft {
  name: string;
  category: ItemCategory;
  sub_category: string;
  color: string;
  secondary_colors?: string[];
  hex_color?: string | null;
  pattern?: string | null;
  fabric?: string | null;
  season?: string[];
  fit?: string | null;
  rise?: string | null;
  inseam_in?: number | null;
  price?: number | null;
  occasion: string[];
  /** Normalized [ymin, xmin, ymax, xmax] (0-1000) bounding only the target garment */
  garment_box?: [number, number, number, number] | null;
}

export interface FitEvaluation {
  score: number; // 0-100
  fitScore: number;
  colorScore: number;
  budgetScore: number;
  gapBonus: number;
  flags: string[];
  badges: string[];
  verdict: 'strong_buy' | 'consider' | 'avoid';
  hemBadge: string | null;
}

export type CapsuleSlotId =
  | 'dark_jeans'
  | 'light_jeans'
  | 'neutral_chinos'
  | 'formal_trousers'
  | 'white_shirt'
  | 'solid_casual_shirts'
  | 'everyday_sneakers'
  | 'formal_shoes';

export interface GapReportItem {
  slot: CapsuleSlotId;
  label: string;
  category: ItemCategory;
  priority: number; // 1 = highest
  ownedCount: number;
  targetCount: number;
  isMissing: boolean;
  recommendedColors: string[];
  suggestedBudgetMax: number;
  rationale: string;
}

export interface OutfitScoreBreakdown {
  occasionFormality: number; // 0.0-1.0
  seasonFabric: number; // 0.0-1.0
  colorHarmony: number; // 0.0-1.0
  patternBalance: number; // 0.0-1.0
  classicStructure: number; // 0.0-1.0
  personalizationRotation: number; // 0.0-1.0
}

export interface OutfitShoeOption {
  footwear: WardrobeItem;
  score: number;
  normalizedScore: number;
  baseScore: number;
  undertoneBoostPct: number;
  breakdown: OutfitScoreBreakdown;
  tags: string[];
  reasons: string[];
}

export interface OutfitSuggestion {
  id: string;
  top: WardrobeItem;
  bottom: WardrobeItem;
  layer?: WardrobeItem;
  footwear?: WardrobeItem;
  alternateFootwear?: WardrobeItem[];
  shoeOptions?: OutfitShoeOption[];
  score: number; // 0-100 rounded
  normalizedScore?: number; // 0.0-1.0
  baseScore: number;
  undertoneBoostPct: number;
  breakdown?: OutfitScoreBreakdown;
  tags?: string[];
  reasons: string[];
}

export interface CapsuleCoverageReport {
  ownedTops: number;
  ownedBottoms: number;
  ownedShoes: number;
  qualifyingTops: number;
  qualifyingBottoms: number;
  qualifyingShoes: number;
  viableOutfits: number;
  targetOutfits: number; // 3 x 3 x 3 = 27
  completionPct: number;
  isCapsuleComplete: boolean;
}

export interface CandidateUnlockReport {
  newOutfitsUnlocked: number;
  averageOutfitScore: number;
  costPerNewOutfit: number | null;
  withinMonthlyBudget: boolean;
  clearsMinThreshold: boolean;
  opposingSlotMatches: number;
}

export interface WardrobeBootstrap {
  profile: UserProfile;
  items: WardrobeItem[];
  recentCheckIns: CheckInLog[];
  savedOutfits?: SavedOutfit[];
}
