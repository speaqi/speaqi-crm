import type { FairDataset } from '../trade-fair-import'
import bit from '../../../scripts/data/fairs/bit-2027.json'
import bmt from '../../../scripts/data/fairs/bmt-2026.json'
import fitur from '../../../scripts/data/fairs/fitur-2027.json'
import itb from '../../../scripts/data/fairs/itb-2027.json'

/**
 * Gli elenchi espositori delle fiere (scripts/data/fairs, scritti da fetch_fairs.py e
 * itb_from_pdf.py), dentro il bundle del server: l'import online non legge il disco.
 * Una fiera nuova si aggiunge qui e nella cartella.
 */
export const FAIR_DATASETS: FairDataset[] = [bit, bmt, fitur, itb] as unknown as FairDataset[]
