/**
 * Backup Restorability Verification Script
 * Reads Extended JSON snapshots, validates JSON integrity,
 * and validates document structure against Mongoose schemas (without modifying live DB).
 */

const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const os = require('os');
const { EJSON } = require('bson');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const Project = require('../models/Project');
const Sprint = require('../models/Sprint');
const Task = require('../models/Task');
const User = require('../models/User');

const modelMap = {
  'projects.json': Project,
  'sprints.json': Sprint,
  'tasks.json': Task,
  'users.json': User
};

async function verifyRestore() {
  const backupRoot = process.env.BACKUP_DIR || path.join(os.homedir(), 'KaizenSprint_Backups');
  const snapshots = fs.existsSync(backupRoot)
    ? fs.readdirSync(backupRoot, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => path.join(backupRoot, entry.name)).sort().reverse()
    : [];
  const backupDir = process.env.BACKUP_PATH || (snapshots.find(directory => fs.readdirSync(directory).some(file => file.endsWith('.json'))) || backupRoot);
  console.log(`[VerifyRestore] Inspecting backups in: ${backupDir}`);

  if (!fs.existsSync(backupDir)) {
    console.error(`[VerifyRestore] ERROR: Backup directory ${backupDir} does not exist.`);
    process.exit(1);
  }

  const manifestPath = path.join(backupDir, 'backup-manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error('Snapshot manifest is missing.');
  const manifest = EJSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!Array.isArray(manifest.collections) || manifest.failedCollections?.length) throw new Error('Snapshot manifest reports a partial or invalid backup.');
  const files = fs.readdirSync(backupDir).filter(file => file.endsWith('.json') && file !== 'backup-manifest.json');
  console.log(`[VerifyRestore] Found ${files.length} collection files:`, files);
  if (!files.length) throw new Error('No collection snapshot files were found.');
  const missingCollectionFiles = manifest.collections.filter(collection => !files.includes(`${collection}.json`));
  if (missingCollectionFiles.length) throw new Error(`Snapshot is missing collection files: ${missingCollectionFiles.join(', ')}`);

  let totalDocuments = 0;
  let validDocuments = 0;
  let invalidDocuments = 0;

  for (const file of files) {
    const filePath = path.join(backupDir, file);
    try {
      const rawData = fs.readFileSync(filePath, 'utf8');
      const docs = EJSON.parse(rawData);
      if (!Array.isArray(docs)) throw new Error('Backup file root must be a JSON array.');
      console.log(`[VerifyRestore] File "${file}": Parsed successfully (${docs.length} documents).`);
      totalDocuments += docs.length;

      const Model = modelMap[file];
      if (Model && Array.isArray(docs)) {
        for (const doc of docs) {
          try {
            // Instantiate Mongoose model to validate schema structure (dry-run validation)
            const instance = new Model(doc);
            const validationError = instance.validateSync();
            if (!validationError) {
              validDocuments++;
            } else {
              console.error(`[VerifyRestore] Schema validation failed in ${file} for doc ID ${doc._id}:`, validationError.message);
              invalidDocuments++;
            }
          } catch (valErr) {
            console.error(`[VerifyRestore] Validation failed in ${file}:`, valErr.message);
            invalidDocuments++;
          }
        }
      }
    } catch (parseErr) {
      console.error(`[VerifyRestore] ERROR: Failed to parse backup for ${file}:`, parseErr.message);
      invalidDocuments++;
    }
  }

  console.log('\n--- Restore Verification Summary ---');
  console.log(`Total Backup Files Verified: ${files.length}`);
  console.log(`Total Documents Checked: ${totalDocuments}`);
  console.log(`Successfully Validated Documents: ${validDocuments}`);
  console.log(`Invalid Documents or Files: ${invalidDocuments}`);
  if (invalidDocuments) throw new Error('Backup verification failed.');
  console.log('[VerifyRestore] Backup structure and schema checks passed.');
}

module.exports = { verifyRestore };

if (require.main === module) {
  verifyRestore().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
