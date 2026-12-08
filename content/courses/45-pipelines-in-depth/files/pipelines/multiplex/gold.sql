-- ============================================================================
-- Gold: a campaign summary for the marketing team.
-- ============================================================================

CREATE OR REFRESH MATERIALIZED VIEW sdpx_campaign_summary
  COMMENT 'Clicks, conversions and cost per campaign and channel'
AS SELECT
  campaign_id,
  channel,
  count(*)                                         AS reports,
  sum(impressions)                                 AS impressions,
  sum(clicks)                                      AS clicks,
  sum(conversions)                                 AS conversions,
  round(sum(spend_usd), 2)                         AS spend_usd,
  round(sum(clicks) / nullif(sum(impressions), 0), 4) AS ctr,
  round(sum(spend_usd) / nullif(sum(conversions), 0), 2) AS cost_per_conversion
FROM sdpx_marketing_events
GROUP BY ALL;
