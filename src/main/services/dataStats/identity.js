"use strict";

const {
  buildAccountPartitionOf,
  legacyPhoneGroup,
  recordAccountKeyOf,
  recordAccountNameOf,
  recordGroupOf,
} = require("../../../shared/accountIdentity.js");
const { listAllAccountRecords } = require("../accountLookup.js");

/** 完整 phone 优先。旧分组名只有在分组内账号唯一时才能用于定位快照。 */
function resolveStatsAccount(phone, platform, records = listAllAccountRecords()) {
  const rows = records.filter((row) => row && row.pt === platform && row.phone);
  const inGroup = rows.filter((row) => recordGroupOf(row) === phone);
  const exact = rows.find((item) => item.phone === phone);
  const multiple = new Set(inGroup.map(recordAccountKeyOf)).size > 1;
  if (!exact && multiple) {
    return { group: phone, platform, ambiguous: true };
  }
  const match = exact || inGroup[0];
  const oldKey = legacyPhoneGroup(phone);
  const row = match || rows.find((item) => recordAccountKeyOf(item) === oldKey);
  return {
    group: row ? recordGroupOf(row) : phone,
    platform,
    partition: buildAccountPartitionOf(row || phone, platform),
    accountName: recordAccountNameOf(row || phone),
    ...(match && !multiple ? {} : { legacyDirectory: phone }),
  };
}

module.exports = { resolveStatsAccount };
