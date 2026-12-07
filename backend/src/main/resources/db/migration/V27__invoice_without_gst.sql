-- An invoice is made with GST or without it. Without GST it carries no tax and is numbered in its own series.
ALTER TABLE invoice ADD COLUMN with_gst BOOLEAN NOT NULL DEFAULT TRUE;
