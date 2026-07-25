import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { api, releasePhotoUrls } from "./api";
import { useAuth } from "./auth";
import { formatVisitDate, todayLocal } from "./date";
import { Globe } from "./Globe";
import type { AppState, Country, ExperienceInput } from "./types";

type View = "atlas" | "journal";
type Notice = { message: string; tone: "success" | "error" };

const emptyState: AppState = {
  user: { id: "", email: "", displayName: "Explorer" },
  countries: [],
  activeQuest: null,
  experiences: [],
};

async function compressPhoto(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
  if (file.size > 15 * 1024 * 1024) throw new Error("Each original photo must be 15 MB or smaller.");

  const image = await createImageBitmap(file);
  const scale = Math.min(1, 1800 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not prepare the photo.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.82),
  );
  if (!blob) throw new Error("This browser could not prepare the photo.");
  return blob;
}

function Stars({ rating }: { rating: number | null }) {
  if (!rating) return <span className="rating empty">Not rated</span>;
  return <span className="rating">★ {rating}</span>;
}

export function App() {
  const { signOut } = useAuth();
  const [state, setState] = useState<AppState>(emptyState);
  const [view, setView] = useState<View>("atlas");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [countryQuery, setCountryQuery] = useState("");
  const [selectedCountry, setSelectedCountry] = useState<Country | null>(null);
  const [loggingCountry, setLoggingCountry] = useState<Country | null>(null);
  const exploreDialog = useRef<HTMLDialogElement>(null);
  const countryDialog = useRef<HTMLDialogElement>(null);
  const mealDialog = useRef<HTMLDialogElement>(null);

  const loadState = useCallback(async () => {
    try {
      const nextState = await api.state();
      setState((currentState) => {
        releasePhotoUrls(currentState);
        return nextState;
      });
    } catch (error) {
      setNotice({ message: error instanceof Error ? error.message : "ScranQuest could not load.", tone: "error" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 4200);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const triedCount = state.countries.filter((country) => country.tried).length;
  const averageRating = useMemo(() => {
    const ratings = state.experiences.flatMap((experience) =>
      experience.rating ? [experience.rating] : [],
    );
    if (!ratings.length) return null;
    return ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length;
  }, [state.experiences]);

  const filteredCountries = useMemo(() => {
    const query = countryQuery.trim().toLocaleLowerCase();
    return state.countries
      .filter((country) => !query || `${country.name} ${country.region}`.toLocaleLowerCase().includes(query))
      .slice(0, 30);
  }, [countryQuery, state.countries]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      setNotice({ message: error instanceof Error ? error.message : "Something went wrong.", tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const startQuest = (countryCode?: string) =>
    run(async () => {
      await api.startQuest(countryCode);
      countryDialog.current?.close();
      exploreDialog.current?.close();
      await loadState();
      setNotice({ message: "Your next culinary destination is ready.", tone: "success" });
      document.getElementById("active-quest")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });

  const openCountry = (country: Country) => {
    setSelectedCountry(country);
    exploreDialog.current?.close();
    countryDialog.current?.showModal();
  };

  const openMeal = (country: Country) => {
    setLoggingCountry(country);
    countryDialog.current?.close();
    mealDialog.current?.showModal();
  };

  const submitMeal = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!loggingCountry) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const photoFiles = Array.from(data.getAll("photos")).filter(
      (value): value is File => value instanceof File && value.size > 0,
    );
    if (photoFiles.length > 4) {
      setNotice({ message: "Choose no more than four photos.", tone: "error" });
      return;
    }
    const rawRating = String(data.get("rating") || "");
    const input: ExperienceInput = {
      countryCode: loggingCountry.code,
      questId:
        state.activeQuest?.countryCode === loggingCountry.code ? state.activeQuest.id : undefined,
      dishName: String(data.get("dishName") || "").trim(),
      restaurant: String(data.get("restaurant") || "").trim(),
      visitedOn: String(data.get("visitedOn") || todayLocal()),
      rating: rawRating ? Number(rawRating) : null,
      notes: String(data.get("notes") || "").trim(),
    };

    void run(async () => {
      const { experienceId } = await api.createExperience(input);
      const photos = await Promise.all(photoFiles.map(compressPhoto));
      await Promise.all(photos.map((photo) => api.uploadPhoto(experienceId, photo)));
      mealDialog.current?.close();
      form.reset();
      setLoggingCountry(null);
      await loadState();
      setNotice({ message: "Meal saved to your private journal.", tone: "success" });
    });
  };

  if (loading) {
    return (
      <main className="loading-screen">
        <span className="brand-mark">SQ</span>
        <p>Opening your culinary atlas…</p>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <button className="brand" onClick={() => setView("atlas")} aria-label="Open ScranQuest atlas">
          <span className="brand-mark">SQ</span>
          <span>ScranQuest</span>
        </button>
        <nav aria-label="Primary navigation">
          <button className={view === "atlas" ? "active" : ""} onClick={() => setView("atlas")}>
            <span>◉</span> Atlas
          </button>
          <button className={view === "journal" ? "active" : ""} onClick={() => setView("journal")}>
            <span>✦</span> Journal
          </button>
          <button onClick={() => void signOut()}>
            <span>↪</span> Sign out
          </button>
        </nav>
        <div className="sidebar-motto">
          <span className="eyebrow">YOUR MOTTO</span>
          <p>One plate closer<br />to the whole world.</p>
        </div>
        <div className="profile">
          <span className="avatar">{state.user.displayName.slice(0, 1).toUpperCase()}</span>
          <span><strong>{state.user.displayName}</strong><small>Private atlas</small></span>
        </div>
      </aside>

      <main className="content">
        {view === "atlas" ? (
          <>
            <header className="page-header">
              <div>
                <span className="eyebrow">YOUR CULINARY ATLAS</span>
                <h1>Where will hunger<br /><em>take you next?</em></h1>
              </div>
              <div className="header-actions">
                <button className="button secondary" onClick={() => exploreDialog.current?.showModal()}>
                  Find a country
                </button>
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() =>
                    state.activeQuest
                      ? openMeal(state.countries.find((country) => country.code === state.activeQuest?.countryCode)!)
                      : void startQuest()
                  }
                >
                  {state.activeQuest ? "Complete quest" : "Pick for me"} <span>↗</span>
                </button>
              </div>
            </header>

            <section className="dashboard">
              <article className="quest-card" id="active-quest">
                {state.activeQuest ? (
                  <>
                    <span className="eyebrow light">ACTIVE QUEST · {state.activeQuest.region.toUpperCase()}</span>
                    <div className="quest-heading">
                      <div>
                        <h2>{state.activeQuest.countryName}</h2>
                        <p>Explore this country’s food in whatever way feels most inviting.</p>
                      </div>
                      <span className="quest-stamp">NEXT</span>
                    </div>
                    <a
                      className="discovery-link"
                      href={`https://www.google.com/search?q=${encodeURIComponent(`traditional dishes from ${state.activeQuest.countryName}`)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Search for typical dishes <span>↗</span>
                    </a>
                    <div className="quest-actions">
                      <button
                        className="button lime"
                        onClick={() => openMeal(state.countries.find((country) => country.code === state.activeQuest?.countryCode)!)}
                      >
                        Log the experience
                      </button>
                      <button
                        className="button ghost"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await api.rerollQuest(state.activeQuest!.id);
                            await loadState();
                            setNotice({ message: "The globe chose again.", tone: "success" });
                          })
                        }
                      >
                        Pick another
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="empty-quest">
                    <span className="compass">✣</span>
                    <span className="eyebrow light">NO ACTIVE QUEST</span>
                    <h2>Let fate pick the next plate.</h2>
                    <p>We’ll choose a country you have not explored yet.</p>
                    <button className="button lime" disabled={busy} onClick={() => void startQuest()}>
                      Spin the globe
                    </button>
                  </div>
                )}
              </article>

              <article className="globe-card">
                <div className="card-heading">
                  <div><span className="eyebrow">LIVE ATLAS</span><h2>Your world, plated.</h2></div>
                  <button className="text-button" onClick={() => exploreDialog.current?.showModal()}>Search list</button>
                </div>
                <Globe
                  countries={state.countries}
                  activeCountryCode={state.activeQuest?.countryCode}
                  onSelect={openCountry}
                />
              </article>

              <article className="stats-card">
                <span className="eyebrow">EXPEDITION LOG</span>
                <div className="progress-number"><strong>{triedCount}</strong><span>of {state.countries.length}<br />countries explored</span></div>
                <div className="progress-track"><i style={{ width: `${state.countries.length ? (triedCount / state.countries.length) * 100 : 0}%` }} /></div>
                <div className="mini-stats">
                  <div><strong>{state.experiences.length}</strong><span>meals logged</span></div>
                  <div><strong>{averageRating ? averageRating.toFixed(1) : "—"}</strong><span>average rating</span></div>
                </div>
              </article>
            </section>

            <section className="recent-section">
              <div className="section-heading">
                <div><span className="eyebrow">FIELD NOTES</span><h2>Recent discoveries</h2></div>
                <button className="text-button" onClick={() => setView("journal")}>View the journal →</button>
              </div>
              <ExperienceGrid experiences={state.experiences.slice(0, 3)} />
            </section>
          </>
        ) : (
          <section className="journal-view">
            <span className="eyebrow">YOUR FOOD MEMOIR</span>
            <h1>The quest journal</h1>
            <p>Every meal is a pin in the map—and a story worth keeping.</p>
            <ExperienceGrid experiences={state.experiences} />
          </section>
        )}
      </main>

      <dialog ref={exploreDialog} className="modal">
        <button className="close-button" onClick={() => exploreDialog.current?.close()} aria-label="Close">×</button>
        <span className="eyebrow">DESTINATION SEARCH</span>
        <h2>Explore somewhere new.</h2>
        <label className="search-field">
          <span className="sr-only">Search countries</span>
          <input
            autoFocus
            value={countryQuery}
            onChange={(event) => setCountryQuery(event.target.value)}
            placeholder="Search by country or region…"
          />
        </label>
        <div className="country-list">
          {filteredCountries.map((country) => (
            <button key={country.code} onClick={() => openCountry(country)}>
              <span><strong>{country.name}</strong><small>{country.region}</small></span>
              <span className={`status-dot ${country.tried ? "tried" : ""}`} aria-label={country.tried ? "Explored" : "Not explored"} />
            </button>
          ))}
        </div>
      </dialog>

      <dialog ref={countryDialog} className="modal country-modal">
        <button className="close-button" onClick={() => countryDialog.current?.close()} aria-label="Close">×</button>
        {selectedCountry && (
          <>
            <span className="eyebrow">{selectedCountry.region.toUpperCase()} · DESTINATION</span>
            <h2>{selectedCountry.name}</h2>
            <p className="modal-copy">
              {selectedCountry.tried
                ? `You have logged ${selectedCountry.visitCount} experience${selectedCountry.visitCount === 1 ? "" : "s"} here.`
                : "This destination is still waiting for its first field note."}
            </p>
            <a
              className="external-card"
              href={`https://www.google.com/search?q=${encodeURIComponent(`traditional dishes from ${selectedCountry.name}`)}`}
              target="_blank"
              rel="noreferrer"
            >
              <span><small>FOOD DISCOVERY</small><strong>Find typical dishes</strong></span><b>↗</b>
            </a>
            <div className="modal-actions">
              <button className="button secondary" onClick={() => openMeal(selectedCountry)}>Log a meal</button>
              {!state.activeQuest && !selectedCountry.tried && (
                <button className="button primary" disabled={busy} onClick={() => void startQuest(selectedCountry.code)}>
                  Make this my quest
                </button>
              )}
            </div>
          </>
        )}
      </dialog>

      <dialog ref={mealDialog} className="modal meal-modal">
        <form onSubmit={submitMeal}>
          <button type="button" className="close-button" onClick={() => mealDialog.current?.close()} aria-label="Close">×</button>
          <span className="eyebrow">{state.activeQuest?.countryCode === loggingCountry?.code ? "COMPLETE QUEST" : "FIELD NOTE"}</span>
          <h2>Log {loggingCountry?.name}.</h2>
          <p className="modal-copy">Only the meal and date are needed. Everything else is optional.</p>
          <label>What did you eat?<input name="dishName" maxLength={160} required placeholder="Dish or meal" /></label>
          <div className="form-row">
            <label>Restaurant<input name="restaurant" maxLength={160} placeholder="Optional" /></label>
            <label>Date<input name="visitedOn" type="date" required defaultValue={todayLocal()} /></label>
          </div>
          <label>
            Rating
            <select name="rating" defaultValue="">
              <option value="">Not rated</option>
              <option value="5">5 · Outstanding</option>
              <option value="4">4 · Very good</option>
              <option value="3">3 · Good</option>
              <option value="2">2 · Not for me</option>
              <option value="1">1 · Rough outing</option>
            </select>
          </label>
          <label>Field notes<textarea name="notes" maxLength={4000} rows={4} placeholder="What surprised you? What would you order again?" /></label>
          <label className="photo-field">Add photos<input name="photos" type="file" accept="image/*" multiple /></label>
          <button className="button primary wide" disabled={busy} type="submit">{busy ? "Saving…" : "Save to journal"}</button>
        </form>
      </dialog>

      {notice && <div className={`notice ${notice.tone}`} role="status">{notice.message}</div>}
    </div>
  );
}

function ExperienceGrid({ experiences }: { experiences: AppState["experiences"] }) {
  if (!experiences.length) {
    return <div className="empty-state">Your journal is ready for its first delicious mess.</div>;
  }
  return (
    <div className="experience-grid">
      {experiences.map((experience) => (
        <article
          className={`experience-card ${experience.photoUrls[0] ? "with-photo" : ""}`}
          key={experience.id}
          style={experience.photoUrls[0] ? { backgroundImage: `url("${experience.photoUrls[0]}")` } : undefined}
        >
          <div>
            <span className="eyebrow">{formatVisitDate(experience.visitedOn)} · {experience.countryCode}</span>
            <h3>{experience.countryName}</h3>
            <p>{experience.dishName}</p>
            <Stars rating={experience.rating} />
          </div>
        </article>
      ))}
    </div>
  );
}
