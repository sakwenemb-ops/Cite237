// Compile-time check: English must have exactly the same keys as French.
import type en from "../messages/en.json";
import type fr from "../messages/fr.json";

type DeepKeys<T> = T extends object ? { [K in keyof T]: [K, DeepKeys<T[K]>] }[keyof T] : never;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

const _keysMatch: Same<DeepKeys<typeof fr>, DeepKeys<typeof en>> = true;
export default _keysMatch;
