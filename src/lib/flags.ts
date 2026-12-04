import { COLORS } from './marks.js';

/**
 * Flags of the picked (owner 4.12.2026: «есть хорошие акции с недостающими метриками — мне нужно следить… флажки,
 * как в TradingView: цвета разные, каждый значит то, что решил пользователь; я смогу визуально видеть состояние
 * акции — готова ли она к покупке»). A flag is a picked security's colour — six of them, from the app's own
 * palette; what a colour means is a name the owner gives it. Not a new list of things: a flag is a property of the
 * star, and «Отмеченные» sorts by it as it does by lists.
 */
export const FLAGS = ['red', 'orange', 'amber', 'green', 'blue', 'purple'] as const;
export type Flag = (typeof FLAGS)[number];
export const isFlag = (v: unknown): v is Flag => (FLAGS as readonly unknown[]).includes(v);
export const flagHex = (f: string) => COLORS[f]?.hex ?? COLORS.slate.hex;
/** the colour's own name, until the owner gives the flag a meaning */
export const flagColorName = (f: string, en: boolean) => (en ? COLORS[f]?.en : COLORS[f]?.ru) ?? f;
