-- Lookups by visitor (the visitor profile, the "visits before paying" count on the Journey tab, and
-- revenue per page or goal) had no usable index, so SQLite walked every session, event or payment of
-- the site through the time index instead. Each of these turns that walk into a direct seek.

-- Replaces (site_id, visitor_id): the extra column serves "sessions before this payment" and the
-- profile's newest-first order without a sort.
DROP INDEX sessions_visitor;
CREATE INDEX sessions_visitor ON sessions (site_id, visitor_id, started_at);

CREATE INDEX events_visitor ON events (site_id, visitor_id, ts);

CREATE INDEX payments_visitor ON payments (site_id, visitor_id, ts);
