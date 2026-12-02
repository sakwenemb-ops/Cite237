import { notFound } from "next/navigation";

/** Unknown paths under a locale render the localised 404 page (inside the layout). */
export default function CatchAll() {
  notFound();
}
