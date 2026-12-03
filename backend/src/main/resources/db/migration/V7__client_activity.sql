-- Calls, meetings and notes with a hospital, and planned follow-ups, shown on its timeline.
-- equipment_id is set when the entry is about one machine, e.g. why its QA was not done this month.
CREATE TABLE client_activity (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id     BIGINT        NOT NULL REFERENCES client (id),
    equipment_id  BIGINT        REFERENCES equipment (id),
    kind          VARCHAR(10)   NOT NULL,
    activity_date DATE          NOT NULL,
    body          VARCHAR(2000) NOT NULL,
    done          BOOLEAN       NOT NULL DEFAULT TRUE,
    done_at       TIMESTAMPTZ,
    created_by    BIGINT        REFERENCES app_user (id),
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT client_activity_kind_valid CHECK (kind IN ('CALL', 'MEETING', 'NOTE')),
    CONSTRAINT client_activity_body_present CHECK (btrim(body) <> ''),
    CONSTRAINT client_activity_note_is_done CHECK (kind <> 'NOTE' OR done),
    CONSTRAINT client_activity_done_at_matches CHECK (done_at IS NULL OR done)
);

CREATE INDEX client_activity_client_idx ON client_activity (client_id, activity_date DESC);
CREATE INDEX client_activity_equipment_idx ON client_activity (equipment_id);
