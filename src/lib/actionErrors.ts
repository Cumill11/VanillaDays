import { isInputError } from "astro:actions";

/** Komunikat dla użytkownika. Błędy walidacji mają w `message` surowy JSON z Zoda. */
export function actionErrorMessage(error: Error): string {
  if (isInputError(error)) {
    return [...new Set(error.issues.map((issue) => issue.message))].join(" ");
  }
  return error.message || "Wystąpił błąd. Spróbuj ponownie.";
}
