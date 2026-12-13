"""
Build the CareLink LST vocabulary from the 57 TunSL dataset signs.

Single source of truth for the dataset signs (translations below, reviewed by hand;
the MIT-licensed MaherAbderrahim/Tunisian-Sign-Language-Translator dictionary was used
as a starting reference and several of its errors were corrected).

Outputs:
  Backend/ai-service/app/vocabulary.json                 (AI service: /predict, /translate)
  Frontend/src/lib/backend/tslVocabulary.ts              (demo-mode seed, generated)
  Backend/supabase/migrations/20261213000000_tsl_vocabulary.sql
  Frontend/public/signs/<key>.jpg                        (one reference photo per sign)

Reference photos: "(First ever) Tunisian Sign Language Dataset", Chakroun W. & Jerbi R. (2023),
Mendeley Data, doi:10.17632/fbjjgzgv7f.1, CC BY 4.0.

Usage:  python scripts/build_vocabulary.py --dataset "<...>/Data"
"""
import argparse
import glob
import json
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
TUNSL = os.path.dirname(HERE)
ROOT = os.path.dirname(TUNSL)
sys.path.insert(0, os.path.join(TUNSL, "src"))

BACKEND_VOCAB = os.path.join(ROOT, "Backend", "ai-service", "app", "vocabulary.json")
FRONT_TS = os.path.join(ROOT, "Frontend", "src", "lib", "backend", "tslVocabulary.ts")
FRONT_SIGNS = os.path.join(ROOT, "Frontend", "public", "signs")
MIGRATION = os.path.join(ROOT, "Backend", "supabase", "migrations", "20261213000000_tsl_vocabulary.sql")

CREATED_AT = "2026-12-13T09:00:00.000Z"
PHOTO_CREDIT = "Reference photo: TunSL dataset (Chakroun & Jerbi, 2023), CC BY 4.0."

# Existing medical entries that also exist in the dataset: attach the dataset sign to them.
MERGE_INTO_EXISTING = {"oui": "yes", "non": "no"}

# key, dataset folder, fr, en, ar, pictogram, category, keywords, note
D = [
    # ---- requests (Demandes)
    ("3aslema", "3aslema", "Bonjour", "Hello", "عسلامة", "👋", "requests", ["bonjour", "salut", "salam", "hello", "hi", "aslema", "3aslema", "عسلامة", "السلام"], ""),
    ("5adamet", "5adamet", "Travail", "Work", "خدمة", "💼", "requests", ["travail", "emploi", "boulot", "job", "work", "khedma", "5edma", "خدمة", "خدمات"], "Meaning to be confirmed by an LST interpreter."),
    ("assam", "assam", "Assam", "Assam", "عسام", "❔", "requests", ["assam"], "Meaning to be confirmed by an LST interpreter."),
    ("barnamjk", "barnamjk", "Ton programme", "Your schedule", "برنامجك", "🗒️", "requests", ["programme", "planning", "schedule", "program", "barnamej", "برنامج", "برنامجك"], ""),
    ("chabeb", "chabeb", "Jeunes", "Youth", "شباب", "🧑", "requests", ["jeune", "jeunes", "jeunesse", "youth", "young", "chabeb", "شباب"], ""),
    ("cv", "cv", "CV", "Résumé (CV)", "سيرة ذاتية", "📄", "requests", ["cv", "curriculum", "resume", "سيفي", "سيرة"], ""),
    ("demande", "demande", "Demande", "Request", "طلب", "📝", "requests", ["demande", "demander", "request", "talab", "طلب"], ""),
    ("enti", "enti", "Toi", "You", "إنتي", "👉", "requests", ["toi", "enti", "inti", "انتي", "إنتي"], ""),
    ("labes", "labes", "Ça va / Bien", "I'm fine", "لاباس", "🙂", "requests", ["bien", "fine", "labes", "labess", "لاباس"], ""),
    ("lyoum", "lyoum", "Aujourd'hui", "Today", "اليوم", "📆", "requests", ["aujourd", "today", "lyoum", "ليوم", "اليوم"], ""),
    ("mar7ba", "mar7ba", "Bienvenue", "Welcome", "مرحبا", "🤗", "requests", ["bienvenue", "welcome", "marhba", "mar7ba", "مرحبا"], ""),
    ("n3awnek", "n3awnek", "Je t'aide", "I'll help you", "نعاونك", "🤝", "requests", ["n3awnek", "nawnek", "نعاونك"], ""),
    ("nekteblk", "nekteblk", "Je t'écris", "I'll write to you", "نكتبلك", "✍️", "requests", ["ecrire", "écrire", "write", "nekteblek", "نكتبلك", "نكتب"], ""),
    ("radio", "radio", "Radio", "Radio", "راديو", "📻", "requests", ["radio", "راديو"], ""),
    ("se7a", "se7a", "Santé", "Health", "صحة", "❤️", "requests", ["sante", "santé", "health", "sa7a", "صحة", "صحتك"], ""),
    ("siye7a", "siye7a", "Tourisme", "Tourism", "سياحة", "🏖️", "requests", ["tourisme", "tourism", "siya7a", "سياحة"], ""),
    ("t7eb", "t7eb", "Tu veux ?", "Do you want?", "تحب", "🙋", "requests", ["vouloir", "veux", "voulez", "want", "t7eb", "theb", "تحب", "نحب"], ""),
    ("ta3lim", "ta3lim", "Enseignement", "Education", "تعليم", "🎓", "requests", ["education", "éducation", "enseignement", "ta3lim", "تعليم"], ""),
    ("ta3raf", "ta3raf", "Tu sais ? / Connaître", "Do you know?", "تعرف", "💡", "requests", ["savoir", "connaitre", "connaître", "sais", "know", "ta3ref", "تعرف"], ""),
    ("ta9ra", "ta9ra", "Lire / Étudier", "Read / study", "تقرا", "📖", "requests", ["lire", "etudier", "étudier", "read", "study", "ta9ra", "تقرا"], ""),
    ("telvza", "telvza", "Télévision", "Television", "تلفزة", "📺", "requests", ["television", "télévision", "tele", "télé", "tv", "telvza", "تلفزة", "تلفزيون"], ""),
    ("tha9afa", "tha9afa", "Culture", "Culture", "ثقافة", "🎭", "requests", ["culture", "tha9afa", "ثقافة"], ""),
    # ---- destinations
    ("baladya", "baladya", "Mairie", "Town hall", "بلدية", "🏛️", "destinations", ["mairie", "municipalite", "municipalité", "baladia", "baladya", "بلدية"], ""),
    ("banka", "banka", "Banque", "Bank", "بنك", "🏦", "destinations", ["banque", "bank", "banka", "بنك", "بانكة"], ""),
    ("bousta", "bousta", "Poste", "Post office", "بوسطة", "📮", "destinations", ["poste", "post", "bousta", "بوسطة", "بريد"], ""),
    ("dar", "dar", "Maison", "Home", "دار", "🏠", "destinations", ["maison", "domicile", "home", "house", "dar", "دار", "منزل"], ""),
    ("ma7kma", "ma7kma", "Tribunal", "Court", "محكمة", "⚖️", "destinations", ["tribunal", "court", "ma7kma", "محكمة"], ""),
    ("mostawsaf", "mostawsaf", "Dispensaire", "Health centre", "مستوصف", "🏥", "destinations", ["dispensaire", "clinique", "clinic", "mostawsaf", "مستوصف"], ""),
    ("sbitar", "sbitar", "Hôpital", "Hospital", "سبيطار", "🏨", "destinations", ["hopital", "hôpital", "hospital", "sbitar", "سبيطار", "مستشفى"], ""),
    ("wzara", "wzara", "Ministère", "Ministry", "وزارة", "🏢", "destinations", ["ministere", "ministère", "ministry", "wzara", "وزارة"], ""),
    # ---- family (Famille)
    ("3ayla", "3ayla", "Famille", "Family", "عايلة", "👨‍👩‍👧", "family", ["famille", "family", "3ayla", "عايلة", "عائلة"], ""),
    ("5al_3am", "5al-3am", "Oncle", "Uncle", "خال / عم", "🧔", "family", ["oncle", "uncle", "khal", "خال", "عم"], ""),
    ("5ou", "5ou", "Frère", "Brother", "خو", "👦", "family", ["frere", "frère", "brother", "khou", "خو", "اخ", "أخ"], ""),
    ("bent", "bent", "Fille", "Girl / daughter", "بنت", "👧", "family", ["fille", "girl", "daughter", "bent", "بنت"], ""),
    ("bou", "bou", "Père", "Father", "بو / بابا", "👨", "family", ["pere", "père", "papa", "father", "dad", "baba", "بابا", "اب", "أب"], ""),
    ("eben", "eben", "Fils", "Son", "ولد / ابن", "👶", "family", ["fils", "son", "weld", "ولد", "ابن"], ""),
    ("jad", "jad", "Grand-père", "Grandfather", "جد", "👴", "family", ["grand-pere", "grand-père", "grandfather", "grandpa", "jed", "جد", "جدي"], ""),
    ("jadda", "jadda", "Grand-mère", "Grandmother", "جدة", "👵", "family", ["grand-mere", "grand-mère", "grandmother", "grandma", "jedda", "جدة", "جدتي"], ""),
    ("mar2a", "mar2a", "Femme", "Woman / wife", "مرا", "👩", "family", ["femme", "épouse", "epouse", "woman", "wife", "mra", "مرا", "امرأة", "مرأة"], ""),
    ("o5t", "o5t", "Sœur", "Sister", "أخت", "👭", "family", ["soeur", "sœur", "sister", "okht", "اخت", "أخت", "اختي"], ""),
    ("om", "om", "Mère", "Mother", "أم / ماما", "🤱", "family", ["mere", "mère", "maman", "mother", "mom", "mama", "ماما", "ام", "أم", "امي"], ""),
    ("tfol", "tfol", "Enfant", "Child", "طفل", "🧒", "family", ["enfant", "child", "kid", "tfol", "طفل", "صغير"], ""),
    # ---- days (Jours)
    ("thnin", "thnin", "Lundi", "Monday", "الاثنين", "🗓️", "days", ["lundi", "monday", "thnin", "تنين", "الاثنين"], ""),
    ("thleth", "thleth", "Mardi", "Tuesday", "الثلاثاء", "🗓️", "days", ["mardi", "tuesday", "thleth", "ثلاث", "الثلاثاء"], ""),
    ("erb3a", "erb3a", "Mercredi", "Wednesday", "الأربعاء", "🗓️", "days", ["mercredi", "wednesday", "arb3a", "erb3a", "اربعاء", "الأربعاء", "الاربعاء"], ""),
    ("5mis", "5mis", "Jeudi", "Thursday", "الخميس", "🗓️", "days", ["jeudi", "thursday", "khmis", "5mis", "خميس", "الخميس"], ""),
    ("jom3a", "jom3a", "Vendredi", "Friday", "الجمعة", "🗓️", "days", ["vendredi", "friday", "jom3a", "جمعة", "الجمعة"], ""),
    ("sebt", "sebt", "Samedi", "Saturday", "السبت", "🗓️", "days", ["samedi", "saturday", "sebt", "سبت", "السبت"], ""),
    ("a7ad", "a7ad", "Dimanche", "Sunday", "الأحد", "🗓️", "days", ["dimanche", "sunday", "a7ad", "ahad", "احد", "الأحد", "الاحد"], ""),
    # ---- transport
    ("car", "car", "Autocar / Bus", "Bus", "كار", "🚌", "transport", ["bus", "autobus", "autocar", "كار", "حافلة"], "In Tunisia, 'car' means a coach / intercity bus."),
    ("karhba", "karhba", "Voiture", "Car", "كرهبة", "🚗", "transport", ["voiture", "car", "karhba", "كرهبة", "سيارة"], ""),
    ("louage", "louage", "Louage", "Shared taxi (louage)", "لواج", "🚐", "transport", ["louage", "lwage", "لواج"], ""),
    ("metro", "métro", "Métro", "Metro / tram", "ميترو", "🚇", "transport", ["metro", "métro", "tram", "ميترو", "مترو"], ""),
    ("taxi", "taxi", "Taxi", "Taxi", "تاكسي", "🚕", "transport", ["taxi", "taksi", "تاكسي", "طاكسي"], ""),
    ("train", "train", "Train", "Train", "تران", "🚆", "transport", ["train", "tran", "تران", "ترينو", "قطار"], ""),
]


def pick_reference_image(folder: str, processor, max_images: int = 40) -> str:
    """Pick the image whose hands are detected with the highest confidence."""
    from hybrid_model import process_detection  # noqa: F401  (ensures same pipeline import works)
    best, best_score = None, -1.0
    for path in sorted(glob.glob(os.path.join(folder, "*.jpg")))[:max_images]:
        rgb = np.ascontiguousarray(np.asarray(Image.open(path).convert("RGB")))
        res = processor.detect_landmarks(rgb)
        if not res.handedness:
            continue
        score = float(np.mean([h[0].score for h in res.handedness]))
        if score > best_score:
            best, best_score = path, score
    if best is None:  # no hand detected anywhere: fall back to the first image
        best = sorted(glob.glob(os.path.join(folder, "*.jpg")))[0]
    return best


def save_photo(src: str, dst: str, width: int = 480) -> None:
    im = Image.open(src).convert("RGB")
    if im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    im.save(dst, "JPEG", quality=85, optimize=True)


def entry(key, folder, fr, en, ar, picto, cat, kws, note):
    desc = f"Tunisian Sign Language (TunSL dataset sign '{folder}'). {note} {PHOTO_CREDIT}".replace("  ", " ")
    return {
        "id": f"sign-{key}", "key": key, "label_fr": fr, "label_en": en, "label_ar": ar,
        "pictogram": picto, "category": cat, "keywords": kws, "description": desc,
        "language": "LST", "video_url": None, "image_url": f"/signs/{key}.jpg",
        "tsl_label": folder, "validation_status": "pending_validation", "created_at": CREATED_AT,
    }


def sql_str(s):
    return "null" if s is None else "'" + str(s).replace("'", "''") + "'"


def sql_arr(a):
    return "array[" + ",".join(sql_str(x) for x in a) + "]::text[]" if a else "'{}'::text[]"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dataset", required=True, help="path to the dataset 'Data' folder")
    args = ap.parse_args()

    folders = {os.path.basename(p): p for p in glob.glob(os.path.join(args.dataset, "*", "*")) if os.path.isdir(p)}
    labels = json.load(open(os.path.join(TUNSL, "models", "label_mapping.json"), encoding="utf-8"))
    model_labels = set(labels.values())
    table_labels = {d[1] for d in D} | set(MERGE_INTO_EXISTING)
    assert model_labels == table_labels == set(folders), (
        f"label mismatch: model-table={model_labels - table_labels}, table-model={table_labels - model_labels}, "
        f"dataset-table={set(folders) - table_labels}")

    from hybrid_model import HandLandmarkProcessor
    processor = HandLandmarkProcessor(model_path=os.path.join(TUNSL, "models", "hand_landmarker.task"))
    os.makedirs(FRONT_SIGNS, exist_ok=True)

    # 1. existing (medical) vocabulary, keep it and attach dataset signs to yes/no
    existing = [e for e in json.load(open(BACKEND_VOCAB, encoding="utf-8")) if not e.get("generated_from_tunsl")]
    by_key = {e["key"]: e for e in existing}
    for folder, key in MERGE_INTO_EXISTING.items():
        e = by_key[key]
        e["tsl_label"] = folder
        e["image_url"] = f"/signs/{key}.jpg"
        if PHOTO_CREDIT not in e["description"]:
            e["description"] = f"{e['description']} {PHOTO_CREDIT}"
        save_photo(pick_reference_image(folders[folder], processor), os.path.join(FRONT_SIGNS, f"{key}.jpg"))
    for e in existing:
        e.setdefault("image_url", None)
        e.setdefault("tsl_label", None)

    # 2. the 55 other dataset signs
    new = []
    for row in D:
        e = entry(*row)
        e["generated_from_tunsl"] = True
        new.append(e)
        save_photo(pick_reference_image(folders[row[1]], processor), os.path.join(FRONT_SIGNS, f"{row[0]}.jpg"))
        print("photo", row[0])

    vocab = existing + new
    keys = [e["key"] for e in vocab]
    assert len(keys) == len(set(keys)), "duplicate keys"

    with open(BACKEND_VOCAB, "w", encoding="utf-8") as f:
        json.dump(vocab, f, ensure_ascii=False, indent=1)

    # 3. frontend demo seed (fields of the SignVocabulary type only)
    fields = ["id", "key", "label_fr", "label_en", "label_ar", "description", "keywords", "language",
              "category", "pictogram", "video_url", "image_url", "validation_status", "created_at"]
    ts_rows = [{k: e[k] for k in fields} for e in vocab]
    with open(FRONT_TS, "w", encoding="utf-8") as f:
        f.write("// GENERATED by TunSL_detection-main/scripts/build_vocabulary.py, do not edit by hand.\n")
        f.write("// Reference photos: TunSL dataset (Chakroun & Jerbi, 2023), CC BY 4.0.\n")
        f.write("import type { SignVocabulary } from '../types'\n\n")
        f.write("export const LST_VOCABULARY: SignVocabulary[] = ")
        f.write(json.dumps(ts_rows, ensure_ascii=False, indent=1))
        f.write("\n")

    # 4. supabase migration
    lines = [
        "-- GENERATED by TunSL_detection-main/scripts/build_vocabulary.py",
        "-- Adds reference photos and the 57 TunSL dataset signs (CC BY 4.0, Chakroun & Jerbi 2023).",
        "alter table public.sign_language_vocabulary add column if not exists image_url text;",
        "",
    ]
    for key in MERGE_INTO_EXISTING.values():
        e = by_key[key]
        lines.append(f"update public.sign_language_vocabulary set image_url = {sql_str(e['image_url'])}, "
                     f"description = {sql_str(e['description'])} where key = {sql_str(key)};")
    lines.append("")
    lines.append("insert into public.sign_language_vocabulary "
                 "(id, key, label_fr, label_en, label_ar, description, keywords, language, category, pictogram, video_url, image_url, validation_status) values")
    vals = [f"  ({sql_str(e['id'])}, {sql_str(e['key'])}, {sql_str(e['label_fr'])}, {sql_str(e['label_en'])}, {sql_str(e['label_ar'])}, "
            f"{sql_str(e['description'])}, {sql_arr(e['keywords'])}, 'LST', {sql_str(e['category'])}, {sql_str(e['pictogram'])}, "
            f"null, {sql_str(e['image_url'])}, 'pending_validation')" for e in new]
    lines.append(",\n".join(vals))
    lines.append("on conflict (key) do update set label_fr = excluded.label_fr, label_en = excluded.label_en, label_ar = excluded.label_ar, "
                 "description = excluded.description, keywords = excluded.keywords, category = excluded.category, "
                 "pictogram = excluded.pictogram, image_url = excluded.image_url;")
    with open(MIGRATION, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")

    with open(os.path.join(FRONT_SIGNS, "CREDITS.txt"), "w", encoding="utf-8") as f:
        f.write("Reference photos of Tunisian Sign Language signs.\n"
                "Source: Chakroun, Wassim; Jerbi, Rihab (2023), \"(First ever) Tunisian Sign Language Dataset\",\n"
                "Mendeley Data, V1, doi: 10.17632/fbjjgzgv7f.1. License: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).\n"
                "Changes: one image selected per sign, resized to 480 px wide.\n")

    print(f"vocabulary: {len(vocab)} entries ({len(existing)} existing + {len(new)} TunSL), photos in {FRONT_SIGNS}")


if __name__ == "__main__":
    main()
