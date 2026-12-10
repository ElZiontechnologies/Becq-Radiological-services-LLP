package com.becq.qamanager.accounts;

/** BECQ's details printed on invoices. They are entered in Settings, which saves them through PUT /api/accounts/profile; Accounts has no screen for them. SAC, GST %, due date, terms and the number prefix are typed on each invoice. */
public record ProfileForm(String companyName, String address, String phone, String email, String gstin, String pan,
		String bankName, String bankAccount, String bankIfsc, String bankBranch, String upiId) {
}
