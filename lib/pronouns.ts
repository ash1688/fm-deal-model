/** How the app refers to a player: the women's save says "she", the men's save says "he". */
export interface Pronouns {
  /** she / he */
  they: string;
  /** her / him */
  them: string;
  /** her / his */
  their: string;
}

export const SHE: Pronouns = { they: "she", them: "her", their: "her" };
export const HE: Pronouns = { they: "he", them: "him", their: "his" };

/** Pronouns for a save id ("women" | "mens"). Kept free of server imports so client components can use it. */
export function pronounsFor(save: string): Pronouns {
  return save === "mens" ? HE : SHE;
}
