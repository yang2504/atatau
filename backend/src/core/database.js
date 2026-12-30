import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function openDatabase(
  path = process.env.ATATAU_DB ||
    fileURLToPath(new URL("../../data/atatau.sqlite", import.meta.url)),
) {
  if (path !== ":memory:")
    mkdirSync(dirname(resolve(path)), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(
    "PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;",
  );
  db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
  transaction(db, () => {
    if (db.prepare("PRAGMA user_version").get().user_version === 0) {
      db.exec(
        readFileSync(new URL("./001-consumption.sql", import.meta.url), "utf8"),
      );
      db.exec("PRAGMA user_version = 1");
    }
  });
  if (db.prepare("PRAGMA user_version").get().user_version < 2) {
    // SQLite requires foreign keys off before rebuilding a referenced table.
    db.exec("PRAGMA foreign_keys = OFF");
    try {
      transaction(db, () => {
        if (db.prepare("PRAGMA user_version").get().user_version >= 2) return;
        db.exec(readFileSync(new URL("./002-operations.sql", import.meta.url), "utf8"));
        if (db.prepare("PRAGMA foreign_key_check").get())
          throw new Error("La migración 002 dejaría referencias sin resolver.");
        db.exec("PRAGMA user_version = 2");
      });
    } finally {
      db.exec("PRAGMA foreign_keys = ON");
    }
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 3) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 3) return;
      // Some installations already got this column with migration 002.
      if (!db.prepare("SELECT 1 FROM pragma_table_info('notes') WHERE name='reply_to'").get())
        db.exec(readFileSync(new URL("./003-note-replies.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 3");
    });
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 4) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 4) return;
      db.exec(readFileSync(new URL("./004-check-in.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 4");
    });
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 5) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 5) return;
      db.exec(readFileSync(new URL("./005-cash-and-room-capacity.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 5");
    });
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 6) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 6) return;
      db.exec(readFileSync(new URL("./006-stay-payments.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 6");
    });
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 7) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 7) return;
      db.exec(readFileSync(new URL("./007-folio-holder.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 7");
    });
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 8) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 8) return;
      db.exec(readFileSync(new URL("./008-reservation-night-rates.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 8");
    });
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 9) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 9) return;
      db.exec(readFileSync(new URL("./009-bcb-rate.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 9");
    });
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 10) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 10) return;
      db.exec(readFileSync(new URL("./010-turns-and-audit.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 10");
    });
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 11) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 11) return;
      db.exec(readFileSync(new URL("./011-schedules-refunds.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 11");
    });
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 12) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 12) return;
      db.exec(readFileSync(new URL("./012-pub-categories.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 12");
    });
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 13) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 13) return;
      db.exec(readFileSync(new URL("./013-group-reservations.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 13");
    });
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 14) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 14) return;
      db.exec(readFileSync(new URL("./014-additional-guests.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 14");
    });
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 15) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 15) return;
      db.exec(readFileSync(new URL("./015-room-transfers.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 15");
    });
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 16) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 16) return;
      db.exec(readFileSync(new URL("./016-pub-photos-credit.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 16");
    });
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 17) {
    db.exec("PRAGMA foreign_keys = OFF");
    try {
      transaction(db, () => {
        if (db.prepare("PRAGMA user_version").get().user_version >= 17) return;
        db.exec(readFileSync(new URL("./017-pub-product-removal.sql", import.meta.url), "utf8"));
        if (db.prepare("PRAGMA foreign_key_check").get())
          throw new Error("La migración 017 dejaría referencias sin resolver.");
        db.exec("PRAGMA user_version = 17");
      });
    } finally {
      db.exec("PRAGMA foreign_keys = ON");
    }
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 18) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 18) return;
      db.exec(readFileSync(new URL("./018-pub-charge-void.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 18");
    });
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 19) {
    db.exec("PRAGMA foreign_keys = OFF");
    try {
      transaction(db, () => {
        if (db.prepare("PRAGMA user_version").get().user_version >= 19) return;
        db.exec(readFileSync(new URL("./019-camilo-payments.sql", import.meta.url), "utf8"));
        if (db.prepare("PRAGMA foreign_key_check").get())
          throw new Error("La migración 019 dejaría referencias sin resolver.");
        db.exec("PRAGMA user_version = 19");
      });
    } finally { db.exec("PRAGMA foreign_keys = ON"); }
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 20) {
    db.exec("PRAGMA foreign_keys = OFF");
    try {
      transaction(db, () => {
        if (db.prepare("PRAGMA user_version").get().user_version >= 20) return;
        db.exec(readFileSync(new URL("./020-dollar-payments.sql", import.meta.url), "utf8"));
        if (db.prepare("PRAGMA foreign_key_check").get())
          throw new Error("La migración 020 dejaría referencias sin resolver.");
        db.exec("PRAGMA user_version = 20");
      });
    } finally { db.exec("PRAGMA foreign_keys = ON"); }
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 21) {
    db.exec("PRAGMA foreign_keys = OFF");
    try {
      transaction(db, () => {
        if (db.prepare("PRAGMA user_version").get().user_version >= 21) return;
        db.exec(readFileSync(new URL("./021-euros-change-fund.sql", import.meta.url), "utf8"));
        if (db.prepare("PRAGMA foreign_key_check").get())
          throw new Error("La migración 021 dejaría referencias sin resolver.");
        db.exec("PRAGMA user_version = 21");
      });
    } finally { db.exec("PRAGMA foreign_keys = ON"); }
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 22) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 22) return;
      db.exec(readFileSync(new URL("./022-bcb-euro.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 22");
    });
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 23) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 23) return;
      db.exec(readFileSync(new URL("./023-bob-payment-rounding.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 23");
    });
  }
  transaction(db, () => {
    if (db.prepare("PRAGMA user_version").get().user_version >= 24) return;
    db.exec(readFileSync(new URL("./024-dorm-bed-changes.sql", import.meta.url), "utf8"));
    db.exec("PRAGMA user_version = 24");
  });
  if (db.prepare("PRAGMA user_version").get().user_version < 25) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 25) return;
      db.exec(readFileSync(new URL("./025-petty-cash-movements.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 25");
    });
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 26) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 26) return;
      db.exec(readFileSync(new URL("./026-reservation-departures.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 26");
    });
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 27) {
    // During the rebuild, reservation_occupancy keeps its reference to the final table name.
    db.exec("PRAGMA foreign_keys = OFF; PRAGMA legacy_alter_table = ON;");
    try {
      transaction(db, () => {
        if (db.prepare("PRAGMA user_version").get().user_version >= 27) return;
        db.exec(readFileSync(new URL("./027-reservation-no-shows.sql", import.meta.url), "utf8"));
        if (db.prepare("PRAGMA foreign_key_check").get())
          throw new Error("La migración 027 dejaría referencias sin resolver.");
        db.prepare("SELECT 1 FROM reservation_occupancy LIMIT 1").get();
        db.exec("PRAGMA user_version = 27");
      });
    } finally { db.exec("PRAGMA legacy_alter_table = OFF; PRAGMA foreign_keys = ON;"); }
  }
  if (db.prepare("PRAGMA user_version").get().user_version < 28) {
    transaction(db, () => {
      if (db.prepare("PRAGMA user_version").get().user_version >= 28) return;
      db.exec(readFileSync(new URL("./028-group-room-folios.sql", import.meta.url), "utf8"));
      db.exec("PRAGMA user_version = 28");
    });
  }
  transaction(db, () => {
    if (db.prepare("PRAGMA user_version").get().user_version >= 29) return;
    db.exec(readFileSync(new URL("./029-partial-stays.sql", import.meta.url), "utf8"));
    if (db.prepare("PRAGMA foreign_key_check").get())
      throw new Error("La migración 029 dejaría referencias sin resolver.");
    db.exec("PRAGMA user_version = 29");
  });
  if (db.prepare("PRAGMA user_version").get().user_version < 30) {
    db.exec("PRAGMA foreign_keys = OFF; PRAGMA legacy_alter_table = ON;");
    try {
      transaction(db, () => {
        if (db.prepare("PRAGMA user_version").get().user_version >= 30) return;
        db.exec(readFileSync(new URL("./030-linked-stay-edits.sql", import.meta.url), "utf8"));
        if (db.prepare("PRAGMA foreign_key_check").get())
          throw new Error("La migración 030 dejaría referencias sin resolver.");
        db.exec("PRAGMA user_version = 30");
      });
    } finally { db.exec("PRAGMA legacy_alter_table = OFF; PRAGMA foreign_keys = ON;"); }
  }
  transaction(db, () => {
    if (db.prepare("PRAGMA user_version").get().user_version >= 31) return;
    db.exec(readFileSync(new URL("./031-private-room-sharing.sql", import.meta.url), "utf8"));
    db.prepare("SELECT 1 FROM reservation_occupancy LIMIT 1").get();
    db.exec("PRAGMA user_version = 31");
  });
  transaction(db, () => {
    if (db.prepare("PRAGMA user_version").get().user_version >= 32) return;
    db.exec(readFileSync(new URL("./032-breakfast-and-totals.sql", import.meta.url), "utf8"));
    db.exec("PRAGMA user_version = 32");
  });
  db.prepare(
    "INSERT OR IGNORE INTO platforms (id,name,active) VALUES (1,'Sin reserva / directo',1),(2,'Booking',1),(3,'Hostelworld',1)",
  ).run();
  return db;
}

export function transaction(db, work) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
