-- QA reminders sent by WhatsApp and mail, from the ULR register and the Scheduler's renewal list: the wording to use,
-- and a record of every reminder sent or tried. A reminder is about a machine; the ULR row it came from is kept too.

-- Each module keeps its own templates: the ULR register and the Scheduler's renewal reminder.
CREATE TABLE reminder_template (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    module     VARCHAR(12)   NOT NULL,
    channel    VARCHAR(10)   NOT NULL,
    name       VARCHAR(80)   NOT NULL,
    subject    VARCHAR(200)  NOT NULL DEFAULT '',
    body       VARCHAR(4000) NOT NULL,
    updated_at TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT reminder_template_module_known CHECK (module IN ('ULR', 'RENEWAL')),
    CONSTRAINT reminder_template_channel_known CHECK (channel IN ('WHATSAPP', 'MAIL')),
    CONSTRAINT reminder_template_name_unique UNIQUE (module, channel, name)
);

-- The wording the ULR register already uses. {placeholders} are filled in for each machine.
INSERT INTO reminder_template (module, channel, name, subject, body) VALUES
('ULR', 'WHATSAPP', 'QA due', '',
 E'Dear {contact},\n\nThe QA test of your {machine} (S/N {serial}) {dueText}. Please let us know a convenient date to carry it out.\n\nLast report: {ulr}\n\nRegards,\nBECQ Radiological Services LLP'),
('ULR', 'MAIL', 'QA due', 'QA test reminder – {machine} S/N {serial}',
 E'Dear {contact},\n\nThe QA test of your {machine} (S/N {serial}) at {institute} {dueText}. Please let us know a convenient date to carry it out.\n\nLast report: {ulr}\nRequest: {requestNo}\n\nRegards,\nBECQ Radiological Services LLP'),
('RENEWAL', 'WHATSAPP', 'Renewal due', '',
 E'Dear {contact},\n\nYour {machine} (S/N {serial}) {dueText} for its periodic QA test ({daysLeft} days left). Shall we book a visit? Reply with a convenient date.\n\nLast report: {ulr}\n\nRegards,\nBECQ Radiological Services LLP'),
('RENEWAL', 'MAIL', 'Renewal due', 'QA renewal due – {machine} S/N {serial}',
 E'Dear {contact},\n\nThe periodic QA test of your {machine} (S/N {serial}) at {institute} {dueText} ({daysLeft} days left). Please reply with a convenient date and we will book the visit.\n\nLast report: {ulr}\n\nRegards,\nBECQ Radiological Services LLP');

CREATE TABLE reminder_log (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    batch_id    UUID          NOT NULL,
    equipment_id BIGINT       NOT NULL REFERENCES equipment (id) ON DELETE CASCADE,
    item_id     BIGINT        REFERENCES service_request_item (id) ON DELETE SET NULL,
    channel     VARCHAR(10)   NOT NULL,
    recipient   VARCHAR(200)  NOT NULL DEFAULT '',
    subject     VARCHAR(200)  NOT NULL DEFAULT '',
    body        VARCHAR(4000) NOT NULL DEFAULT '',
    status      VARCHAR(10)   NOT NULL DEFAULT 'QUEUED',
    error       VARCHAR(300)  NOT NULL DEFAULT '',
    sent_by     BIGINT        REFERENCES app_user (id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
    sent_at     TIMESTAMPTZ,
    CONSTRAINT reminder_log_channel_known CHECK (channel IN ('WHATSAPP', 'MAIL')),
    CONSTRAINT reminder_log_status_known CHECK (status IN ('QUEUED', 'SENT', 'FAILED', 'SKIPPED'))
);

CREATE INDEX reminder_log_batch_idx ON reminder_log (batch_id);
CREATE INDEX reminder_log_equipment_idx ON reminder_log (equipment_id, sent_at DESC);
CREATE INDEX reminder_log_queue_idx ON reminder_log (created_at) WHERE status = 'QUEUED';
