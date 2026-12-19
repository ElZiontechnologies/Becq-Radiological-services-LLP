-- Category from the client's name: words in the name suggest a category (first by priority wins).
-- A category points to the client type (client_folder) it fills; with none, the type does not exist yet and is
-- never made by itself: the admin is asked first.
CREATE TABLE client_category (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        VARCHAR(40) NOT NULL,
    priority    INTEGER     NOT NULL,
    folder_code VARCHAR(20) REFERENCES client_folder (code) ON DELETE SET NULL
);
CREATE UNIQUE INDEX client_category_name_key ON client_category (lower(name));

CREATE TABLE client_category_word (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    category_id BIGINT      NOT NULL REFERENCES client_category (id) ON DELETE CASCADE,
    word        VARCHAR(60) NOT NULL
);
CREATE UNIQUE INDEX client_category_word_key ON client_category_word (lower(word));

-- BECQ tests diagnostic X-ray machines (radiography, C-arm, cath lab, mammography, IOPA, OPG, CBCT, BMD):
-- these are the places that own them. The more telling word comes first: "Dental clinic" is Dental.
INSERT INTO client_category (name, priority) VALUES
    ('Veterinary', 1), ('Dental', 2), ('Medical college', 3), ('Government', 4),
    ('Diagnostic / Scan', 5), ('Hospital', 6), ('Clinic', 7);

INSERT INTO client_category_word (category_id, word)
SELECT c.id, w.word
FROM client_category c
JOIN (VALUES
    ('Veterinary', 'vet'), ('Veterinary', 'veterinary'), ('Veterinary', 'animal'), ('Veterinary', 'pet'),
    ('Dental', 'dental'), ('Dental', 'dentist'), ('Dental', 'dentists'), ('Dental', 'dentistry'), ('Dental', 'teeth'),
    ('Dental', 'tooth'), ('Dental', 'orthodontic'), ('Dental', 'orthodontics'), ('Dental', 'smile'),
    ('Dental', 'maxillofacial'), ('Dental', 'pal maruthuvamanai'),
    ('Medical college', 'medical college'), ('Medical college', 'institute of medical sciences'),
    ('Government', 'govt'), ('Government', 'government'), ('Government', 'gh'), ('Government', 'phc'),
    ('Government', 'chc'), ('Government', 'esi'), ('Government', 'esic'), ('Government', 'headquarters hospital'),
    ('Government', 'railway'),
    ('Diagnostic / Scan', 'scan'), ('Diagnostic / Scan', 'scans'), ('Diagnostic / Scan', 'diagnostic'),
    ('Diagnostic / Scan', 'diagnostics'), ('Diagnostic / Scan', 'imaging'), ('Diagnostic / Scan', 'x ray'),
    ('Diagnostic / Scan', 'xray'), ('Diagnostic / Scan', 'radiology'), ('Diagnostic / Scan', 'lab'),
    ('Diagnostic / Scan', 'labs'), ('Diagnostic / Scan', 'laboratory'),
    ('Hospital', 'hospital'), ('Hospital', 'hospitals'), ('Hospital', 'nursing home'), ('Hospital', 'medical centre'),
    ('Hospital', 'medical center'), ('Hospital', 'multispeciality'), ('Hospital', 'multi speciality'),
    ('Hospital', 'heart'), ('Hospital', 'cardiac'), ('Hospital', 'cancer'), ('Hospital', 'oncology'),
    ('Hospital', 'maternity'), ('Hospital', 'maruthuvamanai'),
    ('Clinic', 'clinic'), ('Clinic', 'clinics'), ('Clinic', 'polyclinic'), ('Clinic', 'health centre'),
    ('Clinic', 'health center'), ('Clinic', 'care centre'), ('Clinic', 'care center')
) AS w (category, word) ON w.category = c.name;

-- A type the office already has with the same name fills its category.
UPDATE client_category c SET folder_code = f.code
FROM client_folder f
WHERE lower(regexp_replace(f.name, '[^a-zA-Z0-9]', '', 'g')) = lower(regexp_replace(c.name, '[^a-zA-Z0-9]', '', 'g'));
