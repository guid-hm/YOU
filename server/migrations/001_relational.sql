-- One tracker per database. The migration runner sets the transaction search path.
CREATE DOMAIN cadence AS text CHECK (VALUE IN ('daily','weekly','monthly'));
CREATE DOMAIN aggregation AS text CHECK (VALUE IN ('sum','count','average','min','max','latest','yes','no'));
CREATE DOMAIN review_kind AS text CHECK (VALUE IN ('weekly','monthly'));
CREATE DOMAIN color_index AS smallint CHECK (VALUE BETWEEN 0 AND 5);
CREATE DOMAIN title AS text CHECK (btrim(VALUE) <> '');

CREATE TABLE settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  saved_at timestamptz(3),
  display_name text NOT NULL DEFAULT '',
  theme text NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark','light')),
  original_weekday smallint NOT NULL DEFAULT 0 CHECK (original_weekday BETWEEN 0 AND 6),
  planning_month smallint NOT NULL DEFAULT 12,
  planning_day smallint NOT NULL DEFAULT 20,
  dismissed_year integer,
  has_examples boolean NOT NULL DEFAULT false,
  CHECK (make_date(2000,planning_month,planning_day) IS NOT NULL)
);
INSERT INTO settings DEFAULT VALUES;
CREATE TABLE review_schedule (
  effective_on date PRIMARY KEY,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6)
);

-- Review membership can retain a category's old name and color after a rename.
CREATE TABLE category_styles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name title NOT NULL,
  color color_index NOT NULL,
  UNIQUE (name,color)
);
CREATE TABLE categories (
  id uuid PRIMARY KEY,
  style_id uuid NOT NULL REFERENCES category_styles,
  position integer NOT NULL
);
CREATE TABLE goals (
  id uuid PRIMARY KEY,
  category_id uuid REFERENCES categories ON DELETE SET NULL,
  active_version uuid NOT NULL,
  position integer NOT NULL,
  archived boolean NOT NULL DEFAULT false,
  sample boolean NOT NULL DEFAULT false
);
CREATE INDEX category_goals ON goals(category_id);

-- Definition rows are inserted once. The mutable pointers live in goals.
CREATE TABLE goal_versions (
  goal_id uuid NOT NULL REFERENCES goals ON DELETE CASCADE,
  version_id uuid NOT NULL,
  name title NOT NULL,
  icon title NOT NULL,
  color color_index NOT NULL,
  start_on date NOT NULL,
  deadline date NOT NULL CHECK (deadline >= start_on),
  prorate boolean NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  PRIMARY KEY (goal_id,version_id)
);
ALTER TABLE goals ADD FOREIGN KEY (id,active_version)
  REFERENCES goal_versions(goal_id,version_id) DEFERRABLE INITIALLY DEFERRED;

-- A measurement belongs to the stable field even when its label changes.
CREATE TABLE fields (
  id uuid PRIMARY KEY,
  goal_id uuid NOT NULL REFERENCES goals ON DELETE CASCADE,
  UNIQUE (goal_id,id)
);
CREATE TABLE field_versions (
  goal_id uuid NOT NULL,
  version_id uuid NOT NULL,
  field_id uuid NOT NULL,
  position integer NOT NULL,
  name title NOT NULL,
  value_type text NOT NULL CHECK (value_type IN ('integer','decimal','text','boolean')),
  frequency cadence NOT NULL,
  unit text NOT NULL,
  PRIMARY KEY (goal_id,version_id,field_id),
  UNIQUE (goal_id,version_id,position),
  FOREIGN KEY (goal_id,version_id) REFERENCES goal_versions ON DELETE CASCADE,
  FOREIGN KEY (goal_id,field_id) REFERENCES fields(goal_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX unique_field_name ON field_versions(goal_id,version_id,lower(name));
CREATE TABLE rules (
  goal_id uuid NOT NULL,
  version_id uuid NOT NULL,
  id uuid NOT NULL,
  field_id uuid NOT NULL,
  position integer NOT NULL,
  kind text NOT NULL CHECK (kind IN ('goal','weekly','monthly')),
  name title,
  operation aggregation NOT NULL,
  comparison text NOT NULL CHECK (comparison IN ('gte','gt','eq','lte','lt','range')),
  target numeric NOT NULL,
  upper_target numeric,
  pace text NOT NULL CHECK (pace IN ('continuous','discrete')),
  PRIMARY KEY (goal_id,version_id,id),
  UNIQUE (goal_id,version_id,position),
  FOREIGN KEY (goal_id,version_id,field_id) REFERENCES field_versions ON DELETE CASCADE,
  CHECK ((kind='goal' AND name IS NULL AND position=0) OR
         (kind<>'goal' AND name IS NOT NULL AND position>0)),
  CHECK ((comparison='range' AND upper_target IS NOT NULL AND upper_target>=target) OR
         (comparison<>'range' AND upper_target IS NULL))
);
CREATE TABLE charts (
  goal_id uuid NOT NULL,
  version_id uuid NOT NULL,
  id uuid NOT NULL,
  field_id uuid NOT NULL,
  position integer NOT NULL,
  operation aggregation NOT NULL,
  grouping cadence NOT NULL,
  style text NOT NULL CHECK (style IN ('line','bar','area')),
  PRIMARY KEY (goal_id,version_id,id),
  FOREIGN KEY (goal_id,version_id,field_id) REFERENCES field_versions ON DELETE CASCADE
);
CREATE TABLE entries (
  field_id uuid NOT NULL REFERENCES fields ON DELETE CASCADE,
  recorded_on date NOT NULL,
  integer_value bigint,
  decimal_value numeric,
  text_value text,
  boolean_value boolean,
  PRIMARY KEY (field_id,recorded_on),
  CHECK (num_nonnulls(integer_value,decimal_value,text_value,boolean_value)=1)
);
CREATE INDEX entries_by_day ON entries(recorded_on);

CREATE FUNCTION validate_entry() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,you AS $$
DECLARE kind text;
BEGIN
  SELECT v.value_type INTO STRICT kind FROM fields f JOIN goals g ON g.id=f.goal_id
    JOIN field_versions v ON (v.goal_id,v.version_id,v.field_id)=(g.id,g.active_version,f.id)
    WHERE f.id=NEW.field_id;
  IF NOT (CASE kind WHEN 'integer' THEN NEW.integer_value IS NOT NULL
            WHEN 'decimal' THEN NEW.decimal_value IS NOT NULL
            WHEN 'boolean' THEN NEW.boolean_value IS NOT NULL
            ELSE NEW.text_value IS NOT NULL END)
    THEN RAISE EXCEPTION 'Invalid entry type' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER entry_type BEFORE INSERT OR UPDATE ON entries
  FOR EACH ROW EXECUTE FUNCTION validate_entry();

CREATE TABLE daily_checkins (day date PRIMARY KEY, sample boolean NOT NULL);
CREATE TABLE journal (
  day date PRIMARY KEY,
  line text NOT NULL,
  starred boolean NOT NULL,
  sample boolean NOT NULL
);
CREATE TABLE letters (
  id uuid PRIMARY KEY,
  position integer NOT NULL,
  subject title NOT NULL,
  body text NOT NULL,
  sent_on date NOT NULL,
  deliver_on date NOT NULL CHECK (deliver_on >= sent_on),
  opened boolean NOT NULL,
  sample boolean NOT NULL
);

CREATE TABLE reviews (
  kind review_kind NOT NULL,
  end_on date NOT NULL,
  start_on date NOT NULL CHECK (start_on <= end_on),
  complete boolean NOT NULL,
  sample boolean NOT NULL,
  original_reflection text,
  PRIMARY KEY (kind,end_on)
);
CREATE TABLE review_goals (
  kind review_kind NOT NULL,
  end_on date NOT NULL,
  goal_id uuid NOT NULL,
  version_id uuid NOT NULL,
  category_style uuid REFERENCES category_styles,
  position integer NOT NULL,
  PRIMARY KEY (kind,end_on,goal_id),
  FOREIGN KEY (kind,end_on) REFERENCES reviews ON DELETE CASCADE,
  FOREIGN KEY (goal_id,version_id) REFERENCES goal_versions ON DELETE CASCADE
);
CREATE INDEX historical_config ON review_goals(goal_id,version_id);
CREATE TABLE review_checkins (
  kind review_kind NOT NULL,
  end_on date NOT NULL,
  field_id uuid NOT NULL REFERENCES fields ON DELETE CASCADE,
  PRIMARY KEY (kind,end_on,field_id),
  FOREIGN KEY (kind,end_on) REFERENCES reviews ON DELETE CASCADE
);
CREATE TABLE review_answers (
  kind review_kind NOT NULL,
  end_on date NOT NULL,
  question smallint NOT NULL CHECK (question BETWEEN 0 AND 5),
  answer text NOT NULL,
  PRIMARY KEY (kind,end_on,question),
  FOREIGN KEY (kind,end_on) REFERENCES reviews ON DELETE CASCADE
);

CREATE TABLE drafts (
  kind cadence NOT NULL,
  end_on date NOT NULL,
  stage text NOT NULL CHECK (stage IN ('checkin','reflection')),
  line text,
  starred boolean,
  PRIMARY KEY (kind,end_on),
  CHECK ((kind='daily' AND stage='checkin') OR (kind<>'daily' AND line IS NULL AND starred IS NULL))
);
-- Preserve partial inputs (including a decimal still being typed) as entered.
CREATE TABLE draft_values (
  kind cadence NOT NULL,
  end_on date NOT NULL,
  field_id uuid NOT NULL REFERENCES fields ON DELETE CASCADE,
  input_text text,
  input_boolean boolean,
  PRIMARY KEY (kind,end_on,field_id),
  FOREIGN KEY (kind,end_on) REFERENCES drafts ON DELETE CASCADE,
  CHECK (num_nonnulls(input_text,input_boolean)=1)
);
CREATE TABLE draft_answers (
  kind review_kind NOT NULL,
  end_on date NOT NULL,
  question smallint NOT NULL CHECK (question BETWEEN 0 AND 5),
  answer text NOT NULL,
  PRIMARY KEY (kind,end_on,question),
  FOREIGN KEY (kind,end_on) REFERENCES drafts ON DELETE CASCADE
);
CREATE VIEW visible_versions AS
 SELECT v.* FROM goal_versions v JOIN goals g ON g.id=v.goal_id
 WHERE g.active_version=v.version_id OR EXISTS (
   SELECT 1 FROM review_goals m WHERE m.goal_id=v.goal_id AND m.version_id=v.version_id
 );
