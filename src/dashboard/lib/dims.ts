/** Every breakdown the API offers: `dim` is what /breakdown takes, `filter` the session filter a click adds. */
export interface DimDef {
  dim: string;
  label: string;
  /** Session filter applied when a row is clicked (absent: not filterable). */
  filter?: string;
  group: 'Source' | 'Location' | 'Technology' | 'Behavior';
  /** Rows link to a page on the site. */
  path?: boolean;
}

export const DIMS: DimDef[] = [
  { dim: 'channel', label: 'Channel', filter: 'channel', group: 'Source' },
  { dim: 'source', label: 'Referrer', filter: 'source', group: 'Source' },
  { dim: 'campaign', label: 'Campaign', filter: 'utm_campaign', group: 'Source' },
  { dim: 'keyword', label: 'Keyword', filter: 'utm_term', group: 'Source' },
  { dim: 'ref', label: 'Ref tag', filter: 'ref', group: 'Source' },
  { dim: 'utm_source', label: 'UTM source', filter: 'utm_source', group: 'Source' },
  { dim: 'utm_medium', label: 'UTM medium', filter: 'utm_medium', group: 'Source' },
  { dim: 'utm_content', label: 'UTM content', filter: 'utm_content', group: 'Source' },
  { dim: 'country', label: 'Country', filter: 'country', group: 'Location' },
  { dim: 'region', label: 'Region', filter: 'region', group: 'Location' },
  { dim: 'city', label: 'City', filter: 'city', group: 'Location' },
  { dim: 'browser', label: 'Browser', filter: 'browser', group: 'Technology' },
  { dim: 'os', label: 'OS', filter: 'os', group: 'Technology' },
  { dim: 'device', label: 'Device', filter: 'device', group: 'Technology' },
  { dim: 'page', label: 'Page', filter: 'page', group: 'Behavior', path: true },
  { dim: 'entry_page', label: 'Entry page', filter: 'entry_page', group: 'Behavior', path: true },
  { dim: 'exit_page', label: 'Exit page', filter: 'exit_page', group: 'Behavior', path: true },
  { dim: 'exit_link', label: 'Exit link', group: 'Behavior' },
  { dim: 'hostname', label: 'Hostname', filter: 'hostname', group: 'Behavior' },
  { dim: 'goal', label: 'Goal', filter: 'goal', group: 'Behavior' },
];

export const dimByKey = (dim: string) => DIMS.find((d) => d.dim === dim)!;

/** Filter key → how its chip is labelled and which dimension renders its value. */
export const FILTERS: Record<string, { label: string; dim: string }> = Object.fromEntries(
  DIMS.filter((d) => d.filter).map((d) => [d.filter!, { label: d.dim === 'page' ? 'Visited page' : d.dim === 'goal' ? 'Completed goal' : d.label, dim: d.dim }]),
);
