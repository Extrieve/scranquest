export type ValidExperience = {
  countryCode: string;
  questId?: string;
  dishName: string;
  restaurant: string;
  visitedOn: string;
  rating: number | null;
  notes: string;
};

function text(value: unknown, maximum: number): string {
  const result = typeof value === "string" ? value.trim() : "";
  if (result.length > maximum) throw new Error("One of the text fields is too long.");
  return result;
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function validateExperienceInput(value: unknown): ValidExperience {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The meal details are invalid.");
  }
  const input = value as Record<string, unknown>;
  const countryCode = text(input.countryCode, 3).toUpperCase();
  const questId = text(input.questId, 80) || undefined;
  const dishName = text(input.dishName, 160);
  const restaurant = text(input.restaurant, 160);
  const visitedOn = text(input.visitedOn, 10);
  const notes = text(input.notes, 4000);
  if (!countryCode || !dishName) throw new Error("Country and meal are required.");
  if (!validDate(visitedOn)) throw new Error("Choose a valid visit date.");

  let rating: number | null = null;
  if (input.rating !== null && input.rating !== undefined && input.rating !== "") {
    rating = Number(input.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new Error("Rating must be from 1 to 5.");
    }
  }
  return { countryCode, questId, dishName, restaurant, visitedOn, rating, notes };
}
