-- Stable keys match the answers already saved by the original six prompts.
CREATE TABLE review_questions (
  question smallint PRIMARY KEY,
  prompt title NOT NULL UNIQUE
);
INSERT INTO review_questions(question,prompt) VALUES
  (0,'What went well?'),
  (1,'What could be improved?'),
  (2,'What prevented me from succeeding, if anything?'),
  (3,'What should I continue doing?'),
  (4,'What should I stop doing, if anything?'),
  (5,'What will I change next period, if anything?');

ALTER TABLE review_answers ADD CONSTRAINT review_question_fk
  FOREIGN KEY (question) REFERENCES review_questions;
ALTER TABLE draft_answers ADD CONSTRAINT draft_question_fk
  FOREIGN KEY (question) REFERENCES review_questions;
