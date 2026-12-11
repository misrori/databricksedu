-- Gold of the health pipeline: what the consumers read.
-- A materialized view: recomputed (incrementally when possible) on every pipeline update.
CREATE OR REFRESH MATERIALIZED VIEW ad_cicd_chol_by_age
COMMENT 'Visits per age group and cholesterol label'
AS SELECT age_group,
          cholest_label,
          count(*)            AS visits,
          round(avg(bmi), 1)  AS avg_bmi
   FROM ad_cicd_health_silver
   GROUP BY age_group, cholest_label;
