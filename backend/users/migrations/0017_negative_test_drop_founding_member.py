"""NEGATIVE TEST of the upgrade check - never merge. Drops a column the version on main still reads."""
from django.db import migrations


def only_a_local_database(apps, schema_editor):
    # A Vercel preview build runs `migrate`; this must never reach a real database.
    if schema_editor.connection.settings_dict["HOST"] not in ("localhost", "127.0.0.1"):
        raise RuntimeError("negative test migration: refusing to run on a database that is not on localhost")


class Migration(migrations.Migration):

    dependencies = [("users", "0016_customuser_user_points_desc_idx")]

    operations = [
        migrations.RunPython(only_a_local_database, migrations.RunPython.noop),
        migrations.RemoveField(model_name="customuser", name="founding_member"),
    ]
