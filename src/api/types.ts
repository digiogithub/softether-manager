// Types for the SoftEther VPN Server JSON-RPC admin API.
//
// Field names and shapes follow the official "SoftEther VPN Server JSON-RPC
// API Suite Document" (src/bin/hamcore/vpnserver_api_doc.html in the
// SoftEther VPN source, Apache License 2.0, Copyright (c) SoftEther VPN
// Project). Only the methods this app uses are typed; the suffix of each key
// encodes its wire type (_u32, _u64, _str, _utf, _bool, _dt, _ip, _bin).

export type Dt = string; // ISO-8601 date as sent by the server
export type Bin = string; // base64

export interface Traffic {
  "Recv.BroadcastBytes_u64": number;
  "Recv.BroadcastCount_u64": number;
  "Recv.UnicastBytes_u64": number;
  "Recv.UnicastCount_u64": number;
  "Send.BroadcastBytes_u64": number;
  "Send.BroadcastCount_u64": number;
  "Send.UnicastBytes_u64": number;
  "Send.UnicastCount_u64": number;
}

export interface ExTraffic {
  "Ex.Recv.BroadcastBytes_u64": number;
  "Ex.Recv.UnicastBytes_u64": number;
  "Ex.Send.BroadcastBytes_u64": number;
  "Ex.Send.UnicastBytes_u64": number;
}

export interface TestResult {
  IntValue_u32: number;
  Int64Value_u64: number;
  StrValue_str: string;
  UniStrValue_utf: string;
}

export interface ServerInfo {
  ServerProductName_str: string;
  ServerVersionString_str: string;
  ServerBuildInfoString_str: string;
  ServerVerInt_u32: number;
  ServerBuildInt_u32: number;
  ServerHostName_str: string;
  ServerType_u32: number; // 0 standalone, 1 farm controller, 2 farm member
  ServerBuildDate_dt: Dt;
  ServerFamilyName_str: string;
  OsType_u32: number;
  OsServicePack_u32: number;
  OsSystemName_str: string;
  OsProductName_str: string;
  OsVendorName_str: string;
  OsVersion_str: string;
  KernelName_str: string;
  KernelVersion_str: string;
}

export interface ServerStatus extends Traffic {
  ServerType_u32: number;
  NumTcpConnections_u32: number;
  NumTcpConnectionsLocal_u32: number;
  NumTcpConnectionsRemote_u32: number;
  NumHubTotal_u32: number;
  NumHubStandalone_u32: number;
  NumHubStatic_u32: number;
  NumHubDynamic_u32: number;
  NumSessionsTotal_u32: number;
  NumSessionsLocal_u32: number;
  NumSessionsRemote_u32: number;
  NumMacTables_u32: number;
  NumIpTables_u32: number;
  NumUsers_u32: number;
  NumGroups_u32: number;
  CurrentTime_dt: Dt;
  CurrentTick_u64: number;
  StartTime_dt: Dt;
  TotalMemory_u64: number;
  UsedMemory_u64: number;
  FreeMemory_u64: number;
  TotalPhys_u64: number;
  UsedPhys_u64: number;
  FreePhys_u64: number;
}

export interface Listener {
  Ports_u32: number;
  Enables_bool: boolean;
  Errors_bool: boolean;
}

export interface HubItem extends ExTraffic {
  HubName_str: string;
  Online_bool: boolean;
  HubType_u32: number;
  NumUsers_u32: number;
  NumGroups_u32: number;
  NumSessions_u32: number;
  NumMacTables_u32: number;
  NumIpTables_u32: number;
  LastCommTime_dt: Dt;
  LastLoginTime_dt: Dt;
  CreatedTime_dt: Dt;
  NumLogin_u32: number;
  IsTrafficFilled_bool: boolean;
}

export interface CreateHubParams {
  HubName_str: string;
  AdminPasswordPlainText_str?: string;
  Online_bool: boolean;
  MaxSession_u32?: number;
  NoEnum_bool?: boolean;
  HubType_u32?: number;
}

export interface HubStatus extends Traffic {
  HubName_str: string;
  Online_bool: boolean;
  HubType_u32: number;
  NumSessions_u32: number;
  NumSessionsClient_u32: number;
  NumSessionsBridge_u32: number;
  NumAccessLists_u32: number;
  NumUsers_u32: number;
  NumGroups_u32: number;
  NumMacTables_u32: number;
  NumIpTables_u32: number;
  SecureNATEnabled_bool: boolean;
  LastCommTime_dt: Dt;
  LastLoginTime_dt: Dt;
  CreatedTime_dt: Dt;
  NumLogin_u32: number;
}

/** 0 anonymous, 1 password, 2 user cert, 3 root cert, 4 RADIUS, 5 NT domain */
export type AuthType = 0 | 1 | 2 | 3 | 4 | 5;

export interface UserItem extends ExTraffic {
  Name_str: string;
  GroupName_str: string;
  Realname_utf: string;
  Note_utf: string;
  AuthType_u32: number;
  NumLogin_u32: number;
  LastLoginTime_dt: Dt;
  DenyAccess_bool: boolean;
  IsTrafficFilled_bool: boolean;
  IsExpiresFilled_bool: boolean;
  Expires_dt: Dt;
}

export interface UserParams {
  HubName_str: string;
  Name_str: string;
  GroupName_str?: string;
  Realname_utf?: string;
  Note_utf?: string;
  ExpireTime_dt?: Dt;
  AuthType_u32: number;
  Auth_Password_str?: string;
  RadiusUsername_utf?: string;
  NtUsername_utf?: string;
  CommonName_utf?: string;
  /** Fixed client certificate for AuthType 2 (DER, base64). */
  UserX_bin?: Bin;
  /** Optional serial restriction for AuthType 3 (signed cert). */
  Serial_bin?: Bin;
  /** Existing password hashes from GetUser; resend them to keep the password unchanged. */
  HashedKey_bin?: Bin;
  NtLmSecureHash_bin?: Bin;
  [policy: `policy:${string}`]: boolean | number | undefined;
}

export interface UserDetail extends Traffic {
  HubName_str: string;
  Name_str: string;
  GroupName_str: string;
  Realname_utf: string;
  Note_utf: string;
  CreatedTime_dt: Dt;
  UpdatedTime_dt: Dt;
  ExpireTime_dt: Dt;
  AuthType_u32: number;
  NumLogin_u32: number;
  UserX_bin?: Bin;
  Serial_bin?: Bin;
  CommonName_utf?: string;
  RadiusUsername_utf?: string;
  NtUsername_utf?: string;
  HashedKey_bin?: Bin;
  NtLmSecureHash_bin?: Bin;
}

export interface GroupItem {
  Name_str: string;
  Realname_utf: string;
  Note_utf: string;
  NumUsers_u32: number;
  DenyAccess_bool: boolean;
}

export interface GroupParams {
  HubName_str: string;
  Name_str: string;
  Realname_utf?: string;
  Note_utf?: string;
}

export interface SessionItem {
  Name_str: string;
  RemoteSession_bool: boolean;
  RemoteHostname_str: string;
  Username_str: string;
  ClientIP_ip: string;
  Hostname_str: string;
  MaxNumTcp_u32: number;
  CurrentNumTcp_u32: number;
  PacketSize_u64: number;
  PacketNum_u64: number;
  LinkMode_bool: boolean;
  SecureNATMode_bool: boolean;
  BridgeMode_bool: boolean;
  Layer3Mode_bool: boolean;
  Client_BridgeMode_bool: boolean;
  Client_MonitorMode_bool: boolean;
  VLanId_u32: number;
  CreatedTime_dt: Dt;
  LastCommTime_dt: Dt;
}

export interface LinkItem {
  AccountName_utf: string;
  Online_bool: boolean;
  Connected_bool: boolean;
  LastError_u32: number;
  ConnectedTime_dt: Dt;
  Hostname_str: string;
  TargetHubName_str: string;
}

export interface AccessItem {
  Id_u32: number;
  Note_utf: string;
  Active_bool: boolean;
  Priority_u32: number;
  Discard_bool: boolean;
  IsIPv6_bool: boolean;
  SrcIpAddress_ip: string;
  SrcSubnetMask_ip: string;
  DestIpAddress_ip: string;
  DestSubnetMask_ip: string;
  Protocol_u32: number;
  SrcPortStart_u32: number;
  SrcPortEnd_u32: number;
  DestPortStart_u32: number;
  DestPortEnd_u32: number;
  SrcUsername_str: string;
  DestUsername_str: string;
}

export interface ConnectionItem {
  Name_str: string;
  Hostname_str: string;
  Ip_ip: string;
  Port_u32: number;
  ConnectedTime_dt: Dt;
  Type_u32: number;
}

export interface ConfigFile {
  FileName_str: string;
  FileData_bin: Bin;
}

export interface LogFileItem {
  ServerName_str: string;
  FilePath_str: string;
  FileSize_u32: number;
  UpdatedTime_dt: Dt;
}

export interface DDnsStatus {
  Err_IPv4_u32: number;
  ErrStr_IPv4_utf: string;
  Err_IPv6_u32: number;
  ErrStr_IPv6_utf: string;
  CurrentHostName_str: string;
  CurrentFqdn_str: string;
  DnsSuffix_str: string;
  CurrentIPv4_str: string;
  CurrentIPv6_str: string;
}

export interface AzureStatus {
  IsEnabled_bool: boolean;
  IsConnected_bool: boolean;
}

export interface SecureNatStatus {
  HubName_str: string;
  NumTcpSessions_u32: number;
  NumUdpSessions_u32: number;
  NumIcmpSessions_u32: number;
  NumDnsSessions_u32: number;
  NumDhcpClients_u32: number;
  IsKernelMode_bool: boolean;
  IsRawIpMode_bool: boolean;
}

export interface CapsItem {
  CapsName_str: string;
  CapsValue_u32: number;
  CapsDescrption_utf: string;
}

// ---- Iteration 2: protocols, certificates, SecureNAT, bridge, clustering

export interface IPsecServices {
  L2TP_Raw_bool: boolean;
  L2TP_IPsec_bool: boolean;
  EtherIP_IPsec_bool: boolean;
  /** IPsec pre-shared key (max 9 chars recommended by SoftEther for Android). */
  IPsec_Secret_str: string;
  L2TP_DefaultHub_str: string;
}

export interface EtherIpId {
  Id_str: string;
  HubName_str: string;
  UserName_str: string;
  Password_str: string;
}

export interface OpenVpnSstpConfig {
  EnableOpenVPN_bool: boolean;
  /** Comma / space separated UDP ports, e.g. "1194". */
  OpenVPNPortList_str: string;
  EnableSSTP_bool: boolean;
}

export interface OpenVpnConfigFile {
  ServerName_str: string;
  FilePath_str: string;
  Offset_u32: number;
  /** ZIP archive with sample .ovpn files (base64). */
  Buffer_bin: Bin;
}

export interface HubRadius {
  HubName_str: string;
  RadiusServerName_str: string;
  RadiusPort_u32: number;
  RadiusSecret_str: string;
  RadiusRetryInterval_u32: number;
}

export interface CaItem {
  Key_u32: number;
  SubjectName_utf: string;
  IssuerName_utf: string;
  Expires_dt: Dt;
}

export interface CrlItem {
  Key_u32: number;
  CrlInfo_utf: string;
}

export interface CrlEntry {
  HubName_str: string;
  Key_u32?: number;
  CommonName_utf?: string;
  Organization_utf?: string;
  Unit_utf?: string;
  Country_utf?: string;
  State_utf?: string;
  Local_utf?: string;
  Serial_bin?: Bin;
  DigestMD5_bin?: Bin;
  DigestSHA1_bin?: Bin;
}

export interface ServerCert {
  /** X.509 certificate, DER (base64). */
  Cert_bin: Bin;
  /** Private key, DER (base64). Sensitive. */
  Key_bin: Bin;
}

export interface SecureNatOption {
  RpcHubName_str: string;
  MacAddress_bin: Bin;
  Ip_ip: string;
  Mask_ip: string;
  UseNat_bool: boolean;
  Mtu_u32: number;
  NatTcpTimeout_u32: number;
  NatUdpTimeout_u32: number;
  UseDhcp_bool: boolean;
  DhcpLeaseIPStart_ip: string;
  DhcpLeaseIPEnd_ip: string;
  DhcpSubnetMask_ip: string;
  DhcpExpireTimeSpan_u32: number;
  DhcpGatewayAddress_ip: string;
  DhcpDnsServerAddress_ip: string;
  DhcpDnsServerAddress2_ip: string;
  DhcpDomainName_str: string;
  SaveLog_bool: boolean;
  ApplyDhcpPushRoutes_bool: boolean;
  DhcpPushRoutes_str: string;
}

export interface NatEntry {
  Id_u32: number;
  Protocol_u32: number; // 0 TCP, 1 UDP, 2 DNS, 3 ICMP
  SrcIp_ip: string;
  SrcHost_str: string;
  SrcPort_u32: number;
  DestIp_ip: string;
  DestHost_str: string;
  DestPort_u32: number;
  CreatedTime_dt: Dt;
  LastCommTime_dt: Dt;
  SendSize_u64: number;
  RecvSize_u64: number;
  TcpStatus_u32: number;
}

export interface DhcpEntry {
  Id_u32: number;
  LeasedTime_dt: Dt;
  ExpireTime_dt: Dt;
  MacAddress_bin: Bin;
  IpAddress_ip: string;
  Mask_u32: number;
  Hostname_str: string;
}

export interface EthDevice {
  DeviceName_str: string;
  NetworkConnectionName_utf: string;
}

export interface LocalBridge {
  DeviceName_str: string;
  HubNameLB_str: string;
  Online_bool: boolean;
  Active_bool: boolean;
  TapMode_bool: boolean;
}

export interface BridgeSupport {
  IsBridgeSupportedOs_bool: boolean;
  IsWinPcapNeeded_bool: boolean;
}

export interface FarmSetting {
  /** 0 standalone, 1 cluster controller, 2 cluster member */
  ServerType_u32: number;
  NumPort_u32: number;
  Ports_u32: number[];
  PublicIp_ip: string;
  ControllerName_str: string;
  ControllerPort_u32: number;
  MemberPasswordPlaintext_str: string;
  Weight_u32: number;
  ControllerOnly_bool: boolean;
}

export interface FarmMember {
  Id_u32: number;
  Controller_bool: boolean;
  ConnectedTime_dt: Dt;
  Ip_ip: string;
  Hostname_str: string;
  Point_u32: number;
  NumSessions_u32: number;
  NumTcpConnections_u32: number;
  NumHubs_u32: number;
  AssignedClientLicense_u32: number;
  AssignedBridgeLicense_u32: number;
}

export interface FarmInfo {
  Id_u32: number;
  Controller_bool: boolean;
  ConnectedTime_dt: Dt;
  Ip_ip: string;
  Hostname_str: string;
  Point_u32: number;
  NumPort_u32: number;
  Ports_u32: number[];
  NumFarmHub_u32: number;
  HubsList: { HubName_str: string; DynamicHub_bool: boolean }[];
  NumSessions_u32: number;
  NumTcpConnections_u32: number;
  Weight_u32: number;
}

export interface FarmConnectionStatus {
  Ip_ip: string;
  Port_u32: number;
  Online_bool: boolean;
  LastError_u32: number;
  StartedTime_dt: Dt;
  FirstConnectedTime_dt: Dt;
  CurrentConnectedTime_dt: Dt;
  NumTry_u32: number;
  NumConnected_u32: number;
  NumFailed_u32: number;
}
