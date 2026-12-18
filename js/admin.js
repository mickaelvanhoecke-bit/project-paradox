window.PP = window.PP || {};

PP.invokeAdminUsers = async function (payload) {
  if (PP.state.mode !== "live" || !PP.state.supabase) {
    throw new Error("Disponible uniquement en mode Supabase Live.");
  }
  const { data, error } = await PP.state.supabase.functions.invoke("admin-users", {
    body: payload,
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data;
};

PP.gmCreateUserAccount = async function ({ email, password, role, teamId, displayName }) {
  const res = await PP.invokeAdminUsers({
    action: "create",
    email,
    password,
    role,
    team_id: teamId || null,
    display_name: displayName || null,
  });
  PP.showToast(`Compte créé pour ${email}`, "success");
  await PP.refreshAllData();
  return res.user;
};

PP.gmResetUserPassword = async function (userId, newPassword, emailLabel = "") {
  await PP.invokeAdminUsers({
    action: "reset_password",
    user_id: userId,
    new_password: newPassword,
  });
  PP.showToast(`Mot de passe réinitialisé${emailLabel ? ` (${emailLabel})` : ""}`, "success");
};
