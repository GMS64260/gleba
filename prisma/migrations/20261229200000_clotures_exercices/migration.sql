-- Clôture d'un exercice (évolution E63). Table nouvelle, aucune donnée existante touchée.
-- Un exercice clos ne change plus : au moment de valider une transaction, la base
-- compare le contenu comptable de la période à l'empreinte prise à la clôture.
-- Une écriture générée supprimée puis recréée à l'identique passe, un paiement reçu
-- l'année suivante aussi ; un montant, une date, un taux ou une catégorie changés, non.
CREATE TABLE "clotures_exercices" (
  "id" SERIAL NOT NULL,
  "user_id" TEXT NOT NULL,
  "annee" INTEGER NOT NULL,
  "edition" INTEGER NOT NULL DEFAULT 1,
  "statut" TEXT NOT NULL DEFAULT 'en_cours',
  "debut" DATE,
  "fin" DATE NOT NULL,
  "instantane" JSONB NOT NULL DEFAULT '{}',
  "soldes" JSONB NOT NULL DEFAULT '[]',
  "fec_nom" TEXT,
  "fec" TEXT,
  "empreinte" TEXT NOT NULL DEFAULT '',
  "note" TEXT,
  "auteur" TEXT,
  "clos_le" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "rouverte_le" TIMESTAMPTZ(3),
  "rouverte_par" TEXT,
  "rouverte_motif" TEXT,
  CONSTRAINT "clotures_exercices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "clotures_exercices_statut_check" CHECK ("statut" IN ('en_cours', 'close', 'rouverte'))
);
CREATE UNIQUE INDEX "clotures_exercices_user_id_annee_edition_key" ON "clotures_exercices"("user_id", "annee", "edition");
-- Une seule clôture en vigueur par exercice.
CREATE UNIQUE INDEX "clotures_exercices_en_vigueur" ON "clotures_exercices"("user_id", "annee") WHERE "statut" <> 'rouverte';
ALTER TABLE "clotures_exercices" ADD CONSTRAINT "clotures_exercices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Jour civil d'une date enregistrée en UTC, comme les bornes d'exercice de l'application.
CREATE FUNCTION gleba_jour_compta(d TIMESTAMP) RETURNS DATE LANGUAGE sql STABLE AS $$
  SELECT ((d AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Paris')::date
$$;

-- Un règlement compte dans la période s'il y a été reçu et n'a pas été retiré comme
-- une erreur de saisie ; rejeté ou annulé plus tard, il y compte encore.
CREATE FUNCTION gleba_reglement_compte(r reglements, fin DATE) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
  SELECT gleba_jour_compta(r.date) <= fin
    AND (r.annule_le IS NULL OR (r.nature_annulation = 'rejet' AND gleba_jour_compta(r.annule_le) > fin))
$$;

-- Une pièce « payée sans détail » l'est par son pointage seul : dès qu'un versement la détaille, c'est lui qui compte.
CREATE FUNCTION gleba_paye_sans_detail(proprietaire TEXT, cle_piece TEXT, pointee BOOLEAN, fin DATE) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
  SELECT COALESCE((
    SELECT d.historique_declare_paye AND NOT EXISTS (
      SELECT 1 FROM reglements r WHERE r.dossier_id = d.id AND (r.annule_le IS NULL OR gleba_reglement_compte(r, fin)))
    FROM cibles_reglement c JOIN dossiers_reglement d ON d.id = c.dossier_id
    WHERE c.user_id = proprietaire AND c.cle = cle_piece
  ), pointee)
$$;

-- Libellé de règlement que porte le mode gardé par une facture (`reglementDepuisModePaiement`).
CREATE FUNCTION gleba_mode_facture(mode TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE lower(translate(btrim(mode), 'ÈÉèé', 'EEee')) WHEN 'especes' THEN 'Espèces' WHEN 'cheque' THEN 'Chèque' WHEN 'virement' THEN 'Virement'
    WHEN 'cb' THEN 'CB' WHEN 'carte bancaire' THEN 'CB' WHEN 'prelevement' THEN 'Prélèvement' END
$$;

-- Contenu comptable d'une période, sans identifiant ni libellé.
-- Une pièce « payée sans détail » y vaut un règlement du jour de la pièce, par le mode
-- qu'elle porte : c'est ainsi que le fichier des écritures la lit. L'inscrire plus tard
-- au journal, tel quel, ne change donc rien ; changer ce mode, si.
CREATE FUNCTION gleba_empreinte_exercice(proprietaire TEXT, debut DATE, fin DATE) RETURNS TEXT LANGUAGE sql STABLE AS $$
  WITH ventes AS MATERIALIZED (
    SELECT v.*, gleba_jour_compta(v.date) AS jour, gleba_paye_sans_detail(proprietaire, CASE
        WHEN NOT v.auto THEN 'vente:manuel:' || v.id
        WHEN v.source_id IS NOT NULL THEN '["vente",' || to_json(v.source_type) || ',"id",' || to_json(v.source_id::text) || ']'
        ELSE '["vente",' || to_json(v.source_type) || ',"ref",' || to_json(v.source_ref) || ']' END, v.paye, fin) AS pointee
    FROM ventes_manuelles v
    WHERE v.user_id = proprietaire AND gleba_jour_compta(v.date) <= fin AND (debut IS NULL OR gleba_jour_compta(v.date) >= debut)
  ), depenses AS MATERIALIZED (
    SELECT d.*, gleba_jour_compta(d.date) AS jour, gleba_paye_sans_detail(proprietaire, CASE
        WHEN NOT d.auto THEN 'depense:manuel:' || d.id
        WHEN d.source_id IS NOT NULL THEN '["depense",' || to_json(d.source_type) || ',"id",' || to_json(d.source_id::text) || ']'
        ELSE '["depense",' || to_json(d.source_type) || ',"ref",' || to_json(d.source_ref) || ']' END, d.paye, fin) AS pointee
    FROM depenses_manuelles d
    WHERE d.user_id = proprietaire AND d.comptable AND gleba_jour_compta(d.date) <= fin AND (debut IS NULL OR gleba_jour_compta(d.date) >= debut)
  ), regimes AS (
    -- Avant le premier régime connu, c'est lui qui vaut (`regimeTvaAu`).
    SELECT p.regime_tva, CASE WHEN row_number() OVER dates > 1 THEN p.date_effet END AS depuis, lead(p.date_effet) OVER dates AS jusque
    FROM regimes_tva_periodes p WHERE p.user_id = proprietaire WINDOW dates AS (ORDER BY p.date_effet NULLS FIRST)
  ), lignes AS (
    SELECT concat_ws('|', 'vente', v.jour, v.categorie, v.module, round(v.taux_tva::numeric, 3),
      round(v.montant::numeric, 2), round(v.montant_ht::numeric, 2), round(v.montant_tva::numeric, 2),
      (SELECT string_agg(x, ';' ORDER BY x) FROM (
        SELECT concat_ws(',', l.atelier, l.categorie, round(l.taux_tva::numeric, 3), round(l.montant_ht::numeric, 2), round(l.montant_tva::numeric, 2), round(l.montant_ttc::numeric, 2)) AS x
        FROM lignes_ventes_manuelles l WHERE l.vente_id = v.id) detail)) AS ligne
    FROM ventes v
    UNION ALL
    SELECT concat_ws('|', 'reglement', v.jour, 'encaissement', round(v.montant::numeric * 100)::bigint, v.mode_reglement) FROM ventes v WHERE v.pointee
    UNION ALL
    SELECT concat_ws('|', 'depense', d.jour, d.categorie, d.module, round(d.taux_tva::numeric, 3),
      round(d.montant::numeric, 2), round(d.montant_ht::numeric, 2), round(d.montant_tva::numeric, 2))
    FROM depenses d
    UNION ALL
    SELECT concat_ws('|', 'reglement', d.jour, 'decaissement', round(d.montant::numeric * 100)::bigint, d.mode_reglement) FROM depenses d WHERE d.pointee
    UNION ALL
    SELECT concat_ws('|', 'facture', gleba_jour_compta(f.date), f.type, f.numero,
      round(f.total_ht::numeric, 2), round(f.total_tva::numeric, 2), round(f.total_ttc::numeric, 2),
      (SELECT string_agg(x, ';' ORDER BY x) FROM (
        SELECT concat_ws(',', l.atelier, l.categorie_comptable, round(l.taux_tva::numeric, 3), round(l.montant_ht::numeric, 2), round(l.montant_tva::numeric, 2), round(l.montant_ttc::numeric, 2)) AS x
        FROM lignes_factures l WHERE l.facture_id = f.id) detail))
    FROM factures f
    WHERE f.user_id = proprietaire AND f.statut IN ('emise', 'payee') AND gleba_jour_compta(f.date) <= fin AND (debut IS NULL OR gleba_jour_compta(f.date) >= debut)
    UNION ALL
    -- Seule une facture née d'une vente a son encaissement au fichier des écritures (`encaissementsDeclares`) :
    -- pour les autres, noter après coup un règlement de l'exercice en changerait la banque.
    SELECT concat_ws('|', CASE WHEN f.nee_d_une_vente AND f.type <> 'avoir' AND gleba_mode_facture(f.mode_paiement) IS NOT NULL THEN 'reglement' ELSE 'pointee' END, p.jour, 'encaissement',
      round((f.total_ttc - COALESCE((SELECT sum(a.total_ttc) FROM factures a WHERE a.facture_origine_id = f.id AND a.user_id = proprietaire AND a.type = 'avoir' AND a.statut IN ('emise', 'payee') AND gleba_jour_compta(a.date) <= fin), 0))::numeric * 100)::bigint,
      COALESCE(gleba_mode_facture(f.mode_paiement), f.mode_paiement))
    FROM factures f CROSS JOIN LATERAL (SELECT gleba_jour_compta(COALESCE(f.date_paiement, f.date)) AS jour) p
    WHERE f.user_id = proprietaire AND f.statut = 'payee' AND p.jour <= fin AND (debut IS NULL OR p.jour >= debut) AND gleba_paye_sans_detail(proprietaire, 'facture:' || f.id, true, fin)
    UNION ALL
    SELECT concat_ws('|', 'reglement', gleba_jour_compta(r.date), d.sens, r.montant_centimes, r.mode_reglement)
    FROM reglements r JOIN dossiers_reglement d ON d.id = r.dossier_id
    WHERE r.user_id = proprietaire AND gleba_reglement_compte(r, fin) AND (debut IS NULL OR gleba_jour_compta(r.date) >= debut)
    UNION ALL
    -- Un bien, un prêt : leur coût passe dans chaque exercice qu'ils traversent, celui-ci compris, depuis leur achat ou leur reprise.
    SELECT concat_ws('|', 'bien', i.date_acquisition, i.mise_en_service, i.nature, i.montant_centimes, i.duree_mois, i.reprise_au, i.reprise_amorti_centimes, i.depense_id IS NOT NULL,
      CASE WHEN i.cede_le <= fin THEN concat_ws(',', i.cede_le, i.motif_sortie) END)
    FROM immobilisations i
    WHERE i.user_id = proprietaire AND COALESCE(i.reprise_au, i.date_acquisition) <= fin AND (debut IS NULL OR i.cede_le IS NULL OR i.cede_le >= debut)
    UNION ALL
    SELECT concat_ws('|', 'emprunt', e.date_deblocage, e.capital_centimes, e.reprise_au, e.reprise_restant_centimes)
    FROM emprunts e WHERE e.user_id = proprietaire AND COALESCE(e.reprise_au, e.date_deblocage) <= fin
    UNION ALL
    SELECT concat_ws('|', 'echeance', h.date, h.capital_centimes, h.interets_centimes, h.assurance_centimes)
    FROM echeances_emprunt h WHERE h.user_id = proprietaire AND h.date <= fin AND (debut IS NULL OR h.date >= debut)
    UNION ALL
    SELECT concat_ws('|', 'inventaire', s.date, s.lignes::text)
    FROM inventaires_stocks s WHERE s.user_id = proprietaire AND s.statut = 'valide' AND s.date <= fin AND (debut IS NULL OR s.date >= debut)
    UNION ALL
    SELECT concat_ws('|', 'solde', t.jour, t.compte_id IS NULL, t.montant_centimes)
    FROM soldes_tresorerie t WHERE t.user_id = proprietaire AND t.remplace_le IS NULL AND t.jour <= fin AND (debut IS NULL OR t.jour >= debut)
    UNION ALL
    SELECT concat_ws('|', 'regime', r.regime_tva, CASE WHEN debut IS NULL OR r.depuis > debut THEN r.depuis END)
    FROM regimes r WHERE (r.depuis IS NULL OR r.depuis <= fin) AND (debut IS NULL OR r.jusque IS NULL OR r.jusque > debut)
    UNION ALL
    SELECT concat_ws('|', 'regime', x.regime_tva) FROM exploitations x WHERE x.user_id = proprietaire AND NOT EXISTS (SELECT 1 FROM regimes)
  )
  SELECT md5(COALESCE(string_agg(md5(ligne), '' ORDER BY md5(ligne)), '')) FROM lignes
$$;

-- Contrôle différé : il se fait une fois, quand la transaction se termine.
-- Une clôture restée « en cours » dix minutes a été interrompue : elle ne verrouille plus (`cloture.server.ts`).
CREATE FUNCTION gleba_exercice_clos() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  ancien JSONB := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  nouveau JSONB := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  proprietaire TEXT := COALESCE(nouveau, ancien) ->> 'user_id';
  colonne TEXT := TG_ARGV[0];
  jours DATE[] := '{}';
  valeur TEXT;
  verrou RECORD;
BEGIN
  -- Une reprise de compte remet les écritures et leurs clôtures ensemble : elle reprend les empreintes elle-même.
  IF current_setting('gleba.reprise_de_compte', true) = 'oui' THEN RETURN NULL; END IF;
  -- Un régime de TVA vaut pour tout ce qui précède le suivant : chaque exercice clos se vérifie.
  IF TG_ARGV[1] = 'toujours' THEN jours := ARRAY['-infinity'::date];
  ELSE
    FOREACH valeur IN ARRAY ARRAY[ancien ->> colonne, nouveau ->> colonne] LOOP
      IF valeur IS NULL THEN CONTINUE; END IF;
      jours := jours || CASE WHEN TG_ARGV[1] = 'jour' THEN valeur::date ELSE gleba_jour_compta(valeur::timestamp) END;
    END LOOP;
  END IF;
  -- Un exercice se clôt une fois terminé : l'année en cours n'est jamais verrouillée.
  IF cardinality(jours) = 0 OR (SELECT min(j) FROM unnest(jours) j) >= date_trunc('year', CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Paris')::date THEN RETURN NULL; END IF;
  -- Partagé entre écritures, exclusif pour une clôture : elle attend celles qui se terminent, les suivantes la voient.
  PERFORM pg_advisory_xact_lock_shared(hashtext('gleba:cloture:' || proprietaire));
  FOR verrou IN
    SELECT c.id, c.annee, c.debut, c.fin, c.empreinte, c.statut FROM clotures_exercices c
    WHERE c.user_id = proprietaire AND (c.statut = 'close' OR (c.statut = 'en_cours' AND c.clos_le > now() - interval '10 minutes'))
      AND EXISTS (SELECT 1 FROM unnest(jours) j WHERE j <= c.fin AND (c.debut IS NULL OR j >= c.debut OR TG_ARGV[2] = 'dure'))
    ORDER BY c.annee
  LOOP
    IF current_setting('gleba.exercice_verifie_' || verrou.id, true) = pg_current_xact_id()::text THEN CONTINUE; END IF;
    IF gleba_empreinte_exercice(proprietaire, verrou.debut, verrou.fin) <> verrou.empreinte THEN
      RAISE EXCEPTION '%:%', CASE verrou.statut WHEN 'close' THEN 'EXERCICE_CLOS' ELSE 'CLOTURE_EN_COURS' END, verrou.annee USING ERRCODE = 'GL409';
    END IF;
    PERFORM set_config('gleba.exercice_verifie_' || verrou.id, pg_current_xact_id()::text, true);
  END LOOP;
  RETURN NULL;
END
$$;

-- Le détail d'une vente ou d'une facture n'a pas de date : il suit sa pièce, qui peut avoir disparu avec lui.
CREATE FUNCTION gleba_exercice_clos_detail() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  ligne JSONB := to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END);
  piece RECORD;
  verrou RECORD;
BEGIN
  IF current_setting('gleba.reprise_de_compte', true) = 'oui' THEN RETURN NULL; END IF;
  IF TG_TABLE_NAME = 'lignes_factures' THEN SELECT f.user_id, f.date INTO piece FROM factures f WHERE f.id = (ligne ->> 'facture_id')::int;
  ELSE SELECT v.user_id, v.date INTO piece FROM ventes_manuelles v WHERE v.id = (ligne ->> 'vente_id')::int; END IF;
  IF piece.user_id IS NULL OR gleba_jour_compta(piece.date) >= date_trunc('year', CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Paris')::date THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock_shared(hashtext('gleba:cloture:' || piece.user_id));
  FOR verrou IN SELECT c.id, c.annee, c.debut, c.fin, c.empreinte, c.statut FROM clotures_exercices c
    WHERE c.user_id = piece.user_id AND (c.statut = 'close' OR (c.statut = 'en_cours' AND c.clos_le > now() - interval '10 minutes')) AND gleba_jour_compta(piece.date) <= c.fin AND (c.debut IS NULL OR gleba_jour_compta(piece.date) >= c.debut)
  LOOP
    IF current_setting('gleba.exercice_verifie_' || verrou.id, true) = pg_current_xact_id()::text THEN CONTINUE; END IF;
    IF gleba_empreinte_exercice(piece.user_id, verrou.debut, verrou.fin) <> verrou.empreinte THEN
      RAISE EXCEPTION '%:%', CASE verrou.statut WHEN 'close' THEN 'EXERCICE_CLOS' ELSE 'CLOTURE_EN_COURS' END, verrou.annee USING ERRCODE = 'GL409';
    END IF;
    PERFORM set_config('gleba.exercice_verifie_' || verrou.id, pg_current_xact_id()::text, true);
  END LOOP;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER exercice_clos AFTER INSERT OR UPDATE OR DELETE ON ventes_manuelles DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gleba_exercice_clos('date', 'instant');
CREATE CONSTRAINT TRIGGER exercice_clos AFTER INSERT OR UPDATE OR DELETE ON depenses_manuelles DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gleba_exercice_clos('date', 'instant');
CREATE CONSTRAINT TRIGGER exercice_clos AFTER INSERT OR UPDATE OR DELETE ON factures DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gleba_exercice_clos('date', 'instant');
CREATE CONSTRAINT TRIGGER exercice_clos_paiement AFTER INSERT OR UPDATE OR DELETE ON factures DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gleba_exercice_clos('date_paiement', 'instant');
CREATE CONSTRAINT TRIGGER exercice_clos AFTER INSERT OR UPDATE OR DELETE ON reglements DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gleba_exercice_clos('date', 'instant');
CREATE CONSTRAINT TRIGGER exercice_clos AFTER INSERT OR UPDATE OR DELETE ON dossiers_reglement DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gleba_exercice_clos('date_piece', 'instant');
CREATE CONSTRAINT TRIGGER exercice_clos AFTER INSERT OR UPDATE OR DELETE ON immobilisations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gleba_exercice_clos('date_acquisition', 'jour', 'dure');
CREATE CONSTRAINT TRIGGER exercice_clos AFTER INSERT OR UPDATE OR DELETE ON emprunts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gleba_exercice_clos('date_deblocage', 'jour', 'dure');
CREATE CONSTRAINT TRIGGER exercice_clos AFTER INSERT OR UPDATE OR DELETE ON echeances_emprunt DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gleba_exercice_clos('date', 'jour');
CREATE CONSTRAINT TRIGGER exercice_clos AFTER INSERT OR UPDATE OR DELETE ON inventaires_stocks DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gleba_exercice_clos('date', 'jour');
CREATE CONSTRAINT TRIGGER exercice_clos AFTER INSERT OR UPDATE OR DELETE ON soldes_tresorerie DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gleba_exercice_clos('jour', 'jour');
CREATE CONSTRAINT TRIGGER exercice_clos AFTER INSERT OR UPDATE OR DELETE ON lignes_ventes_manuelles DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gleba_exercice_clos_detail();
CREATE CONSTRAINT TRIGGER exercice_clos AFTER INSERT OR UPDATE OR DELETE ON lignes_factures DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gleba_exercice_clos_detail();
CREATE CONSTRAINT TRIGGER exercice_clos AFTER INSERT OR UPDATE OR DELETE ON regimes_tva_periodes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gleba_exercice_clos('date_effet', 'toujours', 'dure');
