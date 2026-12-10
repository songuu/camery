ALTER TABLE camery_ingest.scripts
  DROP CONSTRAINT IF EXISTS scripts_format_check,
  DROP CONSTRAINT IF EXISTS scripts_original_check;

ALTER TABLE camery_ingest.scripts
  ADD CONSTRAINT scripts_format_check
    CHECK (format IN ('fountain','csv','tsv','docx','epub','mobi','pdf')),
  ADD CONSTRAINT scripts_original_check
    CHECK (
      octet_length(original) >= 1
      AND octet_length(original) <= CASE WHEN format IN ('epub','mobi','pdf') THEN 32000000 ELSE 8000000 END
    );
