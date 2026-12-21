const isPendingInvitation = (user) =>
  [user?.accountStatus, user?.status].some((value) =>
    /^pending[ _]invitation$/i.test(String(value || "").trim()),
  );

module.exports = { isPendingInvitation };
