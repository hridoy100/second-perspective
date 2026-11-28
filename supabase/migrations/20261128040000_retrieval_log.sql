-- What RAG retrieved for each video-condition entry, and what the AI picked from it.
-- Lets researchers check retrieval relevance (which clips were considered, how similar, which were chosen).
alter table public.entries add column retrieval jsonb;
