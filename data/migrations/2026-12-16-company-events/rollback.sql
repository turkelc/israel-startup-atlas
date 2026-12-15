-- Only if the company-events PR is reverted. Deletes every company event and its sources.
DROP TABLE IF EXISTS company_event_sources;
DROP TABLE IF EXISTS company_events;
