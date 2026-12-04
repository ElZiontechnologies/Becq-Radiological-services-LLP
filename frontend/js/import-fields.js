/* The fields each import fills, with the other names old sheets use for them. Kept free of the page for node --test. */

/** Our client fields, with the other names old sheets use for them (the eLORA sheet's included). */
export const CLIENT_IMPORT_FIELDS = [
  { key: 'name', label: 'Client name', required: true, aliases: ['client', 'clientname', 'hospital', 'hospitalname', 'nameofhospital', 'centrename', 'centername', 'institution', 'institutionname', 'facility', 'facilityname'] },
  { key: 'type', label: 'Type', aliases: ['clienttype', 'category', 'typeofinstitution'] },
  { key: 'phone', label: 'Phone', aliases: ['regmobileno', 'hospitalphone', 'phoneno', 'telephone', 'landline', 'mobile', 'mobileno'] },
  { key: 'email', label: 'Email', aliases: ['mail', 'regmailid', 'emailid', 'hospitalemail'] },
  { key: 'address', label: 'Address', aliases: ['addr', 'street', 'fulladdress', 'address1', 'address2'] },
  { key: 'city', label: 'City', required: true, aliases: ['town', 'place', 'location'] },
  { key: 'district', label: 'District', aliases: ['dist'] },
  { key: 'state', label: 'State', required: true },
  { key: 'pin', label: 'Pincode', aliases: ['pincode', 'postalcode', 'zip', 'zipcode', 'pinno'] },
  { key: 'gstin', label: 'GSTIN', aliases: ['gst', 'gstno', 'gstnumber'] },
  { key: 'elora', label: 'eLORA ID', aliases: ['eloraid', 'elorainstituteid', 'inselorano', 'inseloraid', 'eloranumber'] },
  { key: 'rso', label: 'RSO / Licensee', aliases: ['licensee', 'rsoname', 'radiologicalsafetyofficer'] },
  { key: 'rsoNo', label: 'RSO approval no.', aliases: ['rsoapprovalno', 'rsono'] },
  { key: 'contact', label: 'Contact person', aliases: ['contactperson', 'contactname', 'personname'] },
  { key: 'designation', label: 'Designation', aliases: ['role', 'position'] },
  { key: 'contactPhone', label: 'Contact mobile', aliases: ['contactmobile', 'conpermobileno', 'contactno', 'contactpersonmobile', 'contactpersonphone', 'contactnumber'] },
  { key: 'contactEmail', label: 'Contact email', aliases: ['contactmail', 'conpermailid', 'contactpersonemail', 'contactpersonmail'] }
];

/** Our machine fields, with the other names old sheets use for them. */
export const EQUIPMENT_IMPORT_FIELDS = [
  { key: 'client', label: 'Client (code or name)', required: true, aliases: ['clientcode', 'clientname', 'hospital', 'hospitalname', 'centre', 'centrename', 'institution'] },
  { key: 'modality', label: 'Modality', required: true, aliases: ['equipment', 'equipmenttype', 'machine', 'machinetype', 'unittype', 'typeofequipment'] },
  { key: 'serial', label: 'Serial no.', required: true, aliases: ['serialno', 'serialnumber', 'machineserial', 'machineserialno', 'equipmentserial', 'equipmentserialno', 'unitserialno'] },
  { key: 'make', label: 'Make', aliases: ['manufacturer', 'brand', 'company', 'oem'] },
  { key: 'model', label: 'Model', aliases: ['modelno', 'modelname'] },
  { key: 'aerbStatus', label: 'AERB status', aliases: ['aerbstatus', 'licencestatus', 'licensestatus'] },
  { key: 'licence', label: 'Licence / Reg. no.', aliases: ['licenceno', 'licenseno', 'regno', 'registrationno', 'aerblicence', 'aerblicenceno'] },
  { key: 'tube', label: 'Tube serial', aliases: ['tubeserial', 'tubeserialno', 'tubeno'] },
  { key: 'kvp', label: 'Max kVp', aliases: ['maxkvp'] },
  { key: 'ma', label: 'Max mA', aliases: ['maxma'] },
  { key: 'room', label: 'Room', aliases: ['roomno', 'location', 'department'] },
  { key: 'installationDate', label: 'Installation date', aliases: ['installationdate', 'installedon', 'dateofinstallation', 'installed'] },
  { key: 'lastQa', label: 'Last QA date', aliases: ['lastqa', 'lastqadate', 'qadate', 'dateofqa', 'lastqadone'] },
  { key: 'frequency', label: 'QA frequency (months)', aliases: ['qafrequency', 'frequencymonths', 'qafrequencymonths', 'qacycle'] },
  { key: 'status', label: 'Status', aliases: ['condition', 'workingstatus', 'machinestatus'] }
];
