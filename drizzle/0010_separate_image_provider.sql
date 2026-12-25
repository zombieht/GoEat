-- Only existing image users inherit the formerly shared endpoint and credentials.
INSERT OR IGNORE INTO settings (key, value)
SELECT 'llm.image.' || substr(key, 5), value FROM settings
WHERE key IN ('llm.provider', 'llm.baseUrl', 'llm.apiKey', 'llm.allowPrivateNetwork', 'llm.enabled')
AND EXISTS (SELECT 1 FROM settings WHERE key='llm.imageModel' AND trim(value)<>'');
--> statement-breakpoint
INSERT OR IGNORE INTO settings (key, value)
SELECT 'llm.image.model', trim(value) FROM settings
WHERE key='llm.imageModel' AND trim(value)<>'';
--> statement-breakpoint
-- Do not silently route screenshots to a different model.
UPDATE settings SET value='0' WHERE key='llm.visionEnabled'
AND EXISTS (SELECT 1 FROM settings WHERE key='llm.visionModel' AND trim(value)<>''
  AND trim(value)<>COALESCE((SELECT value FROM settings WHERE key='llm.model'),''));
--> statement-breakpoint
DELETE FROM settings WHERE key IN ('llm.imageModel', 'llm.visionModel');
