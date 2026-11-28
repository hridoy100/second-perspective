// Plain-language descriptions of the thinking traps (labels from Sharma et al., 2023).
// Shown as hints in the rewrite step. `ask` is a generic question to rethink the thought, used when the AI gave
// no tailored hint. Idea carried over from the earlier Cognitive Reframing prototype.
export const TRAP_INFO: Record<string, { name: string; meaning: string; example: string; ask: string }> = {
  "all-or-nothing thinking": { name: "All-or-nothing thinking", meaning: "Seeing things in extremes, with no middle ground.", example: "If it isn't perfect, I failed.", ask: "Is there a middle ground between total success and total failure here?" },
  overgeneralizing: { name: "Overgeneralizing", meaning: "Treating one event as proof of a never-ending pattern.", example: "This always happens to me.", ask: "Is this one event really proof of a pattern?" },
  labeling: { name: "Labeling", meaning: "Judging yourself or others by one action or trait.", example: "I made a mistake, so I'm an idiot.", ask: "Would you use that word for a friend in the same spot?" },
  "fortune telling": { name: "Fortune telling", meaning: "Predicting a bad outcome and treating it as certain.", example: "I'll definitely fail the interview.", ask: "What do you actually know so far, rather than predict?" },
  "mind reading": { name: "Mind reading", meaning: "Assuming you know what others think, usually something negative.", example: "They didn't reply, so they must be annoyed.", ask: "Do you know what they think, or is it a guess?" },
  "emotional reasoning": { name: "Emotional reasoning", meaning: "Treating a feeling as proof that something is true.", example: "I feel useless, so I must be useless.", ask: "Does feeling it make it true?" },
  "should statements": { name: "Should statements", meaning: "Holding yourself to rigid rules about how things must be.", example: "I should never need help.", ask: "What would be a fairer expectation than 'should'?" },
  personalizing: { name: "Personalizing", meaning: "Blaming yourself for things that aren't fully in your control.", example: "The group did badly because of me.", ask: "What else, besides you, played a part in this?" },
  "disqualifying the positive": { name: "Disqualifying the positive", meaning: "Brushing off good things as not counting.", example: "I only passed because it was easy.", ask: "What good part are you brushing aside?" },
  catastrophizing: { name: "Catastrophizing", meaning: "Jumping to the worst possible outcome.", example: "One bad grade will ruin my career.", ask: "What is the most likely outcome, rather than the worst one?" },
  "comparing and despairing": { name: "Comparing and despairing", meaning: "Comparing your struggles to others' highlights.", example: "Everyone else has it figured out.", ask: "Are you comparing your inside to someone else's highlights?" },
  blaming: { name: "Blaming", meaning: "Putting all the responsibility on others, which leaves you feeling powerless.", example: "It's entirely their fault I feel this way.", ask: "Which part of this is within your control?" },
  "negative feeling or emotion": { name: "Stuck on a feeling", meaning: "Getting caught in a painful emotion or belief and replaying it.", example: "I can't stop thinking about it.", ask: "What could help you take one small step, even while it hurts?" },
  magnification: { name: "Magnification", meaning: "Blowing the importance of a negative event out of proportion.", example: "That awkward moment is all anyone will remember.", ask: "How much will this matter a month from now?" },
};
