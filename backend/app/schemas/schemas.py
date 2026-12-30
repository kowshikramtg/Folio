from pydantic import BaseModel, Field, field_validator

LANG = r"^[a-z]{2,3}-IN$"


class Register(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=200)
    password: str = Field(min_length=6, max_length=72)
    name: str = Field(min_length=1, max_length=100)


class Login(BaseModel):
    email: str
    password: str = Field(max_length=72)


class SubjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)

    @field_validator("name")
    @classmethod
    def strip(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Name is required")
        return v.strip()


class DocumentPatch(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=300)
    subject_ids: list[int] | None = None
    last_page: int | None = Field(None, ge=1)
    bookmarks: list[int] | None = None


class Seen(BaseModel):
    paragraph_id: int
    seconds: float = Field(ge=0, le=60)


class Progress(BaseModel):
    page: int = Field(ge=1)
    seen: list[Seen] = Field(default=[], max_length=300)


class HighlightIn(BaseModel):
    page: int = Field(ge=1)
    text: str = Field(min_length=1, max_length=4000)
    rects: list[list[float]] = Field(max_length=100)
    paragraph_id: int | None = None


class NoteRefIn(BaseModel):
    document_id: int
    paragraph_id: int | None = None
    quote: str = Field("", max_length=4000)


class NoteIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    body: str = Field("", max_length=30000)
    kind: str = Field("manual", pattern="^(manual|explanation|passage|voice)$")
    subject_ids: list[int] = []
    refs: list[NoteRefIn] = []
    audio: str | None = Field(None, pattern=r"^[a-f0-9]{32}\.(webm|mp4|ogg|wav)$")


class Turn(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    content: str = Field(max_length=8000)


class Ask(BaseModel):
    question: str = Field(min_length=1, max_length=4000)
    document_id: int | None = None
    selection: str = Field("", max_length=4000)
    paragraph_id: int | None = None
    page: int | None = None
    language: str = Field("en-IN", pattern=LANG)
    history: list[Turn] = Field(default=[], max_length=12)
    spoken: bool = False


class FigureAsk(BaseModel):
    document_id: int
    page: int
    image: str = Field(pattern=r"^data:image/(png|jpeg);base64,", max_length=8_000_000)
    question: str = Field("", max_length=2000)
    language: str = Field("en-IN", pattern=LANG)


class SpeakIn(BaseModel):
    text: str = Field(min_length=1, max_length=2500)
    language: str = Field("en-IN", pattern=LANG)
    pace: float = Field(1.0, ge=0.5, le=2.0)


class TranslateIn(BaseModel):
    text: str = Field(min_length=1, max_length=6000)
    target: str = Field(pattern=LANG)
    formal: bool = False


class QuizIn(BaseModel):
    document_ids: list[int] = []
    count: int = Field(3, ge=1, le=6)
    language: str = Field("en-IN", pattern=LANG)


class AnswerIn(BaseModel):
    answer: str = Field(min_length=1, max_length=6000)


class VisualIn(BaseModel):
    document_id: int
    type: str = Field(pattern="^(concept_map|flowchart|tree|comparison|chart)$")
    selection: str = Field("", max_length=6000)
    page: int | None = None
    language: str = Field("en-IN", pattern=LANG)
