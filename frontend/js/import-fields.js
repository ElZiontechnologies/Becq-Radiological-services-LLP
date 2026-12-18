/* The fields each import fills, with the other names old sheets use for them. Kept free of the page for node --test. */

/*
 * How a heading is matched to a field (see import-match.js):
 *   aliases  the whole heading, written any way ("Ins. eLORA No." = "inselorano"): a sure match.
 *   has      word groups that must all appear in the heading: [[contact words], [mobile words]] is "Contact person mobile".
 *            A word ending in $ must end the heading ("no$": "Contact No" but not "Contact Person Nodal").
 *   not      words that rule the field out, so "Contact person mobile" is never the hospital's phone or the contact's name.
 *   many     several columns may be joined into it (Address line 1 + Address line 2).
 *   vague    headings that could name anything; they count only when a `proof` column is in the sheet too (see related).
 *   secret   a password: taken exactly as written, and never shown on the import page.
 *   fallback a field whose value stands in when this one is left blank (no City: the District).
 */

/** Words for a person we talk to at the hospital. */
const PERSON = ['contactperson', 'contact', 'conper', 'coordinator', 'coordinater', 'incharge', 'spoc', 'poc', 'person'];
/** Words for a phone number. */
const PHONE = ['mobile', 'mobil', 'phone', 'mob', 'cell', 'telephone', 'telno', 'landline', 'whatsapp', 'phno', 'number', 'no$'];

/** The request form's number: 001, SRF 001, BR/26/001. The server writes it our way. */
const SRF = {
  key: 'srf', label: 'SRF no.',
  aliases: ['srf', 'srfno', 'srfnumber', 'srfnum', 'requestno', 'requestnumber', 'jobno', 'jobcardno', 'servicerequestno'],
  has: [[['srf', 'jobcard'], ['no$', 'number', 'num', 'srf']], [['request'], ['no$', 'number']]],
  not: ['date', 'ulr', 'serial']
};

/** Our client fields, with the other names old sheets use for them (the eLORA sheet's and the ULR sheet's included). */
export const CLIENT_IMPORT_FIELDS = [
  {
    key: 'name', label: 'Client name', required: true,
    vague: ['name'], proof: ['address', 'city', 'district', 'state', 'pin', 'gstin', 'elora', 'rso', 'type'],
    aliases: ['client', 'clientname', 'hospital', 'hospitalname', 'nameofhospital', 'nameofthehospital', 'hospitalclinicname',
      'institute', 'institutename', 'instname', 'nameofinstitute', 'nameoftheinstitute', 'institution', 'institutionname',
      'nameofinstitution', 'nameoftheinstitution', 'centre', 'centrename', 'center', 'centername', 'clinic', 'clinicname',
      'facility', 'facilityname', 'organisation', 'organization', 'organisationname', 'organizationname', 'customer',
      'customername', 'party', 'partyname', 'labname', 'scancentre', 'diagnosticcentre', 'nursinghome', 'unitname'],
    has: [[['hospital', 'hosp', 'institut', 'inst', 'client', 'centre', 'center', 'clinic', 'facility', 'organi', 'customer',
      'party', 'lab', 'diagnostic', 'scan', 'nursinghome', 'firm'], ['name', 'nam']]],
    not: ['contact', 'person', 'conper', 'licensee', 'licencee', 'rso', 'user', 'owner', 'doctor', 'director', 'coordinator',
      'incharge', 'employee', 'staff', 'student', 'patient', 'product', 'item', 'father', 'bank', 'mail', 'phone', 'mobile',
      'address', 'adress', 'equipment', 'machine', 'model', 'make', 'manufacturer',
      'elora', 'id$', 'code', 'type', 'district', 'city', 'state']
  },
  {
    key: 'type', label: 'Type',
    aliases: ['clienttype', 'category', 'typeofinstitution', 'institutiontype', 'institutetype', 'hospitaltype', 'typeofhospital',
      'facilitytype', 'typeofclient'],
    has: [[['type', 'category', 'catagory']]],
    not: ['equipment', 'machine', 'modality', 'unit', 'xray', 'tube', 'test', 'report', 'contact', 'gst']
  },
  {
    key: 'phone', label: 'Phone',
    aliases: ['regmobileno', 'regmobile', 'regmobilenumber', 'regphone', 'regphoneno', 'hospitalphone', 'hospitalmobile',
      'hospitalphoneno', 'hospitalmobileno', 'phoneno', 'phonenumber', 'telephone', 'telephoneno', 'landline', 'landlineno',
      'mobile', 'mobileno', 'mobilenumber', 'cell', 'cellno', 'tel', 'telno', 'ph', 'phno', 'mob', 'mobno', 'whatsapp',
      'officephone', 'officeno'],
    has: [[['mobile', 'mobil', 'phone', 'mob', 'cell', 'telephone', 'telno', 'landline', 'whatsapp', 'phno']]],
    not: [...PERSON, 'rso', 'licensee', 'licencee', 'mail', 'alternat']
  },
  {
    key: 'email', label: 'Email',
    aliases: ['mail', 'mailid', 'emailid', 'emailaddress', 'mailaddress', 'regmailid', 'regemail', 'regemailid', 'regmail',
      'hospitalemail', 'hospitalmail', 'hospitalemailid', 'hospitalmailid', 'officialemail', 'officialmail', 'officemail'],
    has: [[['mail']]],
    not: [...PERSON, 'rso', 'licensee', 'licencee', 'alternat']
  },
  {
    key: 'address', label: 'Address', many: true,
    aliases: ['addr', 'adress', 'addres', 'street', 'fulladdress', 'address1', 'address2', 'address3', 'addressline1',
      'addressline2', 'line1', 'line2', 'area', 'locality', 'streetaddress', 'postaladdress', 'hospitaladdress',
      'instituteaddress', 'institutionaddress', 'doorno', 'doornostreet', 'landmark'],
    has: [[['address', 'adress', 'addres', 'addr', 'street', 'line1', 'line2', 'locality', 'doorno', 'landmark']]],
    not: ['mail', 'web']
  },
  {
    key: 'city', label: 'City', fallback: 'district',
    aliases: ['town', 'place', 'location', 'village', 'cityname', 'citytown', 'towncity', 'townvillage', 'cityvillage'],
    has: [[['city', 'town', 'village', 'place']]],
    not: ['district', 'state', 'pin']
  },
  {
    key: 'district', label: 'District',
    aliases: ['dist', 'distt', 'districtname'],
    has: [[['district', 'distt', 'distric', 'dist']]],
    not: ['state', 'pin']
  },
  {
    key: 'state', label: 'State',
    aliases: ['statename', 'stateut', 'stateunionterritory'],
    has: [[['state']]],
    not: ['statement', 'pin', 'district']
  },
  {
    key: 'pin', label: 'Pincode',
    aliases: ['pin', 'pincode', 'pinno', 'pinnumber', 'postalcode', 'postcode', 'zip', 'zipcode'],
    has: [[['pincode', 'pin', 'zip', 'postal', 'postcode']]],
    not: ['mail']
  },
  {
    key: 'gstin', label: 'GSTIN',
    aliases: ['gst', 'gstno', 'gstnumber', 'gstinno', 'gstinnumber'],
    has: [[['gst']]]
  },
  {
    key: 'elora', label: 'eLORA ID',
    aliases: ['eloraid', 'elorainstituteid', 'inselorano', 'inseloraid', 'eloranumber', 'elorano', 'eloraregno', 'eloracode',
      'eloraregistrationno', 'instituteid', 'insid', 'insno'],
    has: [[['elora', 'elor']]]
  },
  {
    key: 'rso', label: 'RSO / Licensee',
    aliases: ['licensee', 'licencee', 'licensename', 'licenseename', 'licenceename', 'nameoflicensee', 'nameofthelicensee',
      'rso', 'rsoname', 'nameofrso', 'radiologicalsafetyofficer', 'safetyofficer'],
    has: [[['licensee', 'licencee', 'lisensee', 'licensse', 'rso', 'radiologicalsafety', 'safetyofficer']]],
    not: ['approval', 'number', 'no$', 'id$', 'mobile', 'phone', 'mail', 'regno', 'person', 'contact', 'conper']
  },
  {
    key: 'rsoNo', label: 'RSO approval no.',
    aliases: ['rsoapprovalno', 'rsono', 'rsoapprovalnumber', 'rsonumber', 'rsoid', 'rsoregno', 'rsoapproval'],
    has: [[['rso', 'safetyofficer'], ['approval', 'number', 'no$', 'id$', 'regno']]],
    not: ['mobile', 'phone', 'mail', 'person', 'contact', 'conper']
  },
  {
    key: 'contact', label: 'Contact person',
    aliases: ['contactperson', 'contactname', 'contactpersonname', 'nameofcontactperson', 'nameofthecontactperson', 'personname',
      'conper', 'conpername', 'coordinator', 'coordinatorname', 'incharge', 'inchargename', 'poc', 'spoc'],
    has: [[PERSON]],
    not: [...PHONE, 'mail', 'desig', 'role']
  },
  {
    key: 'designation', label: 'Designation',
    aliases: ['role', 'position', 'post', 'contactdesignation', 'designationofcontactperson', 'contactpersondesignation'],
    has: [[['designation', 'desig', 'role', 'position']]]
  },
  {
    key: 'contactPhone', label: 'Contact mobile',
    aliases: ['contactmobile', 'conpermobileno', 'conpermobile', 'conperphone', 'conperno', 'contactno', 'contactnumber',
      'contactpersonmobile', 'contactpersonmobileno', 'contactpersonphone', 'contactpersonno', 'contactphoneno',
      'coordinatormobile', 'inchargemobile'],
    has: [[PERSON, PHONE]],
    not: ['mail', 'name', 'desig']
  },
  {
    key: 'contactEmail', label: 'Contact email',
    aliases: ['contactmail', 'conpermailid', 'conpermail', 'conperemail', 'contactemailid', 'contactmailid', 'contactpersonemail',
      'contactpersonmail', 'contactpersonemailid', 'coordinatoremail'],
    has: [[PERSON, ['mail']]],
    not: ['name', 'mobile', 'phone', 'number', 'no$', 'desig']
  },
  SRF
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
  { key: 'room', label: 'Location', aliases: ['room', 'roomno', 'location', 'department'] },
  { key: 'installationDate', label: 'Installation date', aliases: ['installationdate', 'installedon', 'dateofinstallation', 'installed'] },
  { key: 'lastQa', label: 'Last QA date', aliases: ['lastqa', 'lastqadate', 'qadate', 'dateofqa', 'lastqadone'] },
  { key: 'frequency', label: 'QA frequency (months)', aliases: ['qafrequency', 'frequencymonths', 'qafrequencymonths', 'qacycle'] },
  { key: 'status', label: 'Status', aliases: ['condition', 'workingstatus', 'machinestatus'] }
];

const clientField = (key) => CLIENT_IMPORT_FIELDS.find((f) => f.key === key);
/** A client's own detail in a sheet of machines: never a column about the machine or its test ("Mobile unit", "Test person"). */
const clientDetail = (key) => {
  const f = clientField(key);
  return { ...f, not: [...(f.not || []), 'equip', 'machine', 'unit', 'xray', 'model', 'serial', 'test', 'qa', 'report', 'ulr', 'srf', 'date'] };
};

/** The ULR register's fields: one row per machine on a request, as BECQ's ULR sheet and its export. */
export const ULR_IMPORT_FIELDS = [
  SRF,
  {
    key: 'requestDate', label: 'Request date',
    aliases: ['requestdate', 'srfdate', 'dateofrequest', 'receiveddate', 'requestedon', 'date'],
    has: [[['request', 'srf', 'received'], ['date', 'on$']]],
    not: ['test', 'report', 'recal', 'due', 'next']
  },
  {
    ...clientField('name'), key: 'client', label: 'Institute name',
    aliases: [...clientField('name').aliases, 'institutename', 'instname', 'clientname'],
    not: [...clientField('name').not, 'date', 'srf', 'ulr']
  },
  clientField('address'),
  // Needed only for an institute that is not registered yet; the server says so for that row.
  clientField('city'),
  clientField('district'),
  clientField('state'),
  clientField('pin'),
  // The institute's other details: they fill what the client has empty.
  ...['phone', 'email', 'gstin', 'elora', 'rso', 'rsoNo', 'contact', 'designation', 'contactPhone', 'contactEmail'].map(clientDetail),
  {
    key: 'ulrNo', label: 'ULR no.',
    aliases: ['ulr', 'ulrno', 'ulrnumber', 'reportno', 'reportnumber', 'certificateno', 'certificatenumber'],
    has: [[['ulr']]],
    not: ['date']
  },
  {
    key: 'reportDate', label: 'QA report date',
    aliases: ['qareportdate', 'reportdate', 'reportdonedate', 'qareportdone', 'qareport', 'reportissuedon', 'dateofreport', 'reportissued'],
    has: [[['report'], ['date', 'done', 'issued', 'on$']]],
    not: ['test', 'recal', 'no$', 'number', 'ulr']
  },
  {
    key: 'modality', label: 'Equipment', required: true,
    aliases: ['equipment', 'equipmentdetails', 'equipmenttype', 'equipmentname', 'modality', 'machine', 'machinetype',
      'typeofequipment', 'unit', 'unittype'],
    has: [[['equip', 'modality', 'machine']]],
    not: ['serial', 'model', 'make', 'no$', 'number', 'date', 'id$']
  },
  { key: 'make', label: 'Make', aliases: ['manufacturer', 'brand', 'company', 'oem', 'makename'], has: [[['make', 'manufactur', 'brand']]], not: ['date'] },
  { key: 'model', label: 'Model', aliases: ['modelno', 'modelname', 'makemodel', 'makeandmodel'], has: [[['model']]], not: ['date'] },
  {
    key: 'serial', label: 'Serial no.', required: true,
    aliases: ['serialno', 'serialnumber', 'equipmentserialno', 'machineserialno', 'machineserial', 'equipmentserial', 'slnoofequipment'],
    has: [[['serial']]],
    not: ['tube', 'date']
  },
  {
    key: 'testDate', label: 'QA test done date',
    aliases: ['qatestdonedate', 'qatestdate', 'testdate', 'qadate', 'qadonedate', 'testdonedate', 'dateoftest', 'dateofqa', 'lastqadate', 'qadoneon', 'testedon'],
    has: [[['test', 'qa'], ['date', 'done', 'on$']]],
    not: ['report', 'recal', 'next', 'due', 'request', 'result']
  },
  { key: 'qaResult', label: 'QA result', aliases: ['qaresult', 'result', 'testresult', 'passfail', 'overallresult'], has: [[['result', 'passfail']]] },
  {
    key: 'recalibration', label: 'Recalibration date',
    aliases: ['recalibrationdate', 'recalibration', 'recaldate', 'recalibrationdue', 'nextqadate', 'nextqa', 'nextduedate', 'duedate',
      'validupto', 'validtill', 'validity', 'nextcalibration'],
    has: [[['recal', 'nextdue', 'nextqa', 'validupto', 'validtill', 'validity', 'nextcalib']]],
    not: ['days', 'left']
  }
];

/** The fields of a saved eLORA login. The registration IDs only help to find the client and the machine. */
export const CREDENTIAL_IMPORT_FIELDS = [
  {
    ...clientField('name'), key: 'client', label: 'Client (code or name)', proof: ['username', 'password', 'elora'],
    aliases: [...clientField('name').aliases, 'clientname', 'clientcode']
  },
  { key: 'serial', label: 'Machine serial no.', aliases: ['serial', 'serialno', 'serialnumber', 'machineserial', 'machineserialno', 'equipmentserialno', 'unitserialno'], has: [[['serial']]], not: ['tube'] },
  {
    key: 'username', label: 'Username', required: true,
    aliases: ['user', 'userid', 'username', 'login', 'loginid', 'loginname', 'elorausername', 'elorauserid', 'eloraloginid', 'eloralogin',
      'portalusername', 'portaluserid', 'aerbusername', 'aerbuserid']
  },
  {
    key: 'password', label: 'Password', required: true, secret: true,
    aliases: ['passwd', 'pwd', 'pass', 'passcode', 'loginpassword', 'userpassword', 'elorapassword', 'elorapwd', 'portalpassword', 'aerbpassword']
  },
  { ...clientField('elora'), label: 'eLORA institute ID' },
  { key: 'aerb', label: 'AERB equipment ID', aliases: ['aerbid', 'aerbequipmentid', 'aerbequipmentno', 'equipmentid'] },
  { key: 'licence', label: 'Licence / Reg. no.', aliases: ['licence', 'licenceno', 'license', 'licenseno', 'licenceregno', 'regno', 'registrationno', 'aerblicenceno'] }
];
