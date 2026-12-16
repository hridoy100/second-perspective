// Parts of the study that are built but switched off. Flip a flag to bring a part back.

// The video/voice-diary concept page (pages/Diary.tsx), once shown after the comparison questions.
// Set aside for now: participants go from Compare straight to Done, and /diary is not reachable.
export const SHOW_DIARY = false;

// The choice of response kind (Feel heard first / Another perspective / A next step) and tone on the write page
// (components/SupportPicker.tsx). Hidden: three options confused participants. Everyone gets the default,
// "Another perspective" in a "Balanced" tone (DEFAULT_SUPPORT in types.ts); the follow-up box can still adjust it.
export const SHOW_SUPPORT_PICKER = false;

// The "Your story, continued" curve on the result page (components/StoryShift.tsx), which draws the thought ending at
// its hardest moment and the reframe carrying it further. Hidden for now; the analysis is still generated and saved.
export const SHOW_STORY_SHIFT = false;

// The "Researcher panel" button in the header (components/ResearcherDrawer.tsx: interview probes, telemetry and live
// notes). Hidden from participants; a researcher can still open it with ?researcher=1 in the page address.
export const SHOW_RESEARCHER_PANEL = false;
