export type Country = {
  code: string;
  name: string;
  region: string;
  tried: boolean;
  visitCount: number;
  averageRating: number | null;
};

export type Quest = {
  id: string;
  countryCode: string;
  countryName: string;
  region: string;
  status: "active" | "completed" | "abandoned";
  chosenAt: string;
};

export type Experience = {
  id: string;
  countryCode: string;
  countryName: string;
  dishName: string;
  restaurant: string;
  visitedOn: string;
  rating: number | null;
  notes: string;
  photoUrls: string[];
  createdAt: string;
};

export type UserProfile = {
  id: string;
  email: string;
  displayName: string;
};

export type AppState = {
  user: UserProfile;
  countries: Country[];
  activeQuest: Quest | null;
  experiences: Experience[];
};

export type ExperienceInput = {
  countryCode: string;
  questId?: string;
  dishName: string;
  restaurant: string;
  visitedOn: string;
  rating: number | null;
  notes: string;
};
