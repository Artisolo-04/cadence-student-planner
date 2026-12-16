const pool = require("../config/db");

async function createResource(
  userId,
  { subjectId, folderName, resourceType, title, urlPath, fileSizeBytes, mimeType, pageCount }
) {
  const result = await pool.query(
    `INSERT INTO subject_resources
       (user_id, subject_id, folder_name, resource_type, title, url_path,
        file_size_bytes, mime_type, page_count)
     SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9
     WHERE $2::INTEGER IS NULL
        OR EXISTS (
          SELECT 1 FROM subjects s WHERE s.id = $2::INTEGER AND s.user_id = $1
        )
     RETURNING id, user_id, subject_id, folder_name, resource_type, title, url_path,
               file_size_bytes, mime_type, page_count, created_at, updated_at`,
    [
      userId,
      subjectId ?? null,
      folderName ?? null,
      resourceType,
      title,
      urlPath,
      fileSizeBytes ?? null,
      mimeType ?? null,
      pageCount ?? null,
    ]
  );
  return result.rows[0];
}

async function findResourcesByUserId(userId) {
  const result = await pool.query(
    `SELECT r.id, r.subject_id, s.name AS subject_name, r.folder_name,
            r.resource_type, r.title, r.url_path,
            r.file_size_bytes, r.mime_type, r.page_count,
            r.created_at, r.updated_at
     FROM subject_resources r
     LEFT JOIN subjects s ON s.id = r.subject_id AND s.user_id = r.user_id
     WHERE r.user_id = $1
     ORDER BY r.created_at DESC`,
    [userId]
  );
  return result.rows;
}

async function findResourceById(id, userId) {
  const result = await pool.query(
    `SELECT id, user_id, subject_id, folder_name, resource_type, title, url_path,
            file_size_bytes, mime_type, page_count
     FROM subject_resources WHERE id = $1 AND user_id = $2`,
    [id, userId]
  );
  return result.rows[0];
}

async function updateResource(id, userId, updates) {
  const setClauses = [];
  const values = [];
  let paramIndex = 1;
  let subjectIdParam = null;

  if (Object.prototype.hasOwnProperty.call(updates, "title")) {
    setClauses.push(`title = $${paramIndex++}`);
    values.push(updates.title);
  }
  if (Object.prototype.hasOwnProperty.call(updates, "subjectId")) {
    subjectIdParam = paramIndex;
    setClauses.push(`subject_id = $${paramIndex++}`);
    values.push(updates.subjectId);
  }
  if (Object.prototype.hasOwnProperty.call(updates, "folderName")) {
    setClauses.push(`folder_name = $${paramIndex++}`);
    values.push(updates.folderName);
  }

  if (setClauses.length === 0) return null;

  setClauses.push("updated_at = NOW()");
  values.push(id, userId);
  const idParam = paramIndex++;
  const userIdParam = paramIndex++;

  const subjectOwnershipClause = subjectIdParam
    ? ` AND ($${subjectIdParam}::INTEGER IS NULL OR EXISTS (
         SELECT 1 FROM subjects s
         WHERE s.id = $${subjectIdParam}::INTEGER AND s.user_id = $${userIdParam}
       ))`
    : "";

  const result = await pool.query(
    `UPDATE subject_resources
     SET ${setClauses.join(", ")}
     WHERE id = $${idParam} AND user_id = $${userIdParam}${subjectOwnershipClause}
     RETURNING id, user_id, subject_id, folder_name, resource_type, title, url_path,
               file_size_bytes, mime_type, page_count, created_at, updated_at`,
    values
  );
  return result.rows[0];
}

async function deleteResource(id, userId) {
  const result = await pool.query(
    "DELETE FROM subject_resources WHERE id = $1 AND user_id = $2 RETURNING id",
    [id, userId]
  );
  return result.rows[0];
}

async function deleteResourcesByFolder(userId, folderName) {
  const result = await pool.query(
    `DELETE FROM subject_resources
     WHERE user_id = $1 AND folder_name = $2
     RETURNING id, resource_type, url_path`,
    [userId, folderName]
  );
  return result.rows;
}

async function renameResourcesFolder(userId, oldName, newName) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const taken = await client.query(
      "SELECT 1 FROM subject_resources WHERE user_id = $1 AND folder_name = $2 LIMIT 1",
      [userId, newName]
    );
    if (taken.rowCount > 0) {
      await client.query("ROLLBACK");
      return { conflict: true, count: 0 };
    }
    const result = await client.query(
      `UPDATE subject_resources
       SET folder_name = $3, updated_at = NOW()
       WHERE user_id = $1 AND folder_name = $2
       RETURNING id`,
      [userId, oldName, newName]
    );
    await client.query("COMMIT");
    return { conflict: false, count: result.rowCount };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  createResource,
  findResourcesByUserId,
  findResourceById,
  updateResource,
  deleteResource,
  deleteResourcesByFolder,
  renameResourcesFolder,
};
