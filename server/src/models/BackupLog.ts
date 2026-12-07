import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';

// 备份日志接口
interface BackupLogAttributes {
  id: number;
  filename: string;
  filepath: string;
  filesize: number;
  backupType: 'manual' | 'auto';
  dataScope: 'full' | 'basic' | 'business';
  format: 'json' | 'sql';
  status: 'success' | 'failed' | 'in_progress';
  errorMessage?: string;
  createdBy?: number;
  createdAt?: Date;
  updatedAt?: Date;
}

class BackupLog
  extends Model<
    BackupLogAttributes,
    Optional<BackupLogAttributes, 'id' | 'errorMessage' | 'createdBy' | 'createdAt' | 'updatedAt'>
  >
  implements BackupLogAttributes
{
  public id!: number;
  public filename!: string;
  public filepath!: string;
  public filesize!: number;
  public backupType!: 'manual' | 'auto';
  public dataScope!: 'full' | 'basic' | 'business';
  public format!: 'json' | 'sql';
  public status!: 'success' | 'failed' | 'in_progress';
  public errorMessage?: string;
  public createdBy?: number;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

BackupLog.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    filename: {
      type: DataTypes.STRING(255),
      allowNull: false,
      comment: '备份文件名',
    },
    filepath: {
      type: DataTypes.STRING(500),
      allowNull: false,
      comment: '备份文件路径',
    },
    filesize: {
      type: DataTypes.BIGINT,
      allowNull: false,
      defaultValue: 0,
      comment: '文件大小（字节）',
    },
    backupType: {
      type: DataTypes.ENUM('manual', 'auto'),
      allowNull: false,
      defaultValue: 'manual',
      comment: '备份类型：手动/自动',
    },
    dataScope: {
      type: DataTypes.ENUM('full', 'basic', 'business'),
      allowNull: false,
      defaultValue: 'full',
      comment: '数据范围：全部/基础/业务',
    },
    format: {
      type: DataTypes.ENUM('json', 'sql'),
      allowNull: false,
      defaultValue: 'json',
      comment: '备份格式',
    },
    status: {
      type: DataTypes.ENUM('success', 'failed', 'in_progress'),
      allowNull: false,
      defaultValue: 'in_progress',
      comment: '备份状态',
    },
    errorMessage: {
      type: DataTypes.TEXT,
      allowNull: true,
      comment: '错误信息',
    },
    createdBy: {
      type: DataTypes.INTEGER,
      allowNull: true,
      comment: '创建人ID',
    },
  },
  {
    sequelize,
    tableName: 'backup_logs',
    timestamps: true,
    indexes: [{ fields: ['backup_type'] }, { fields: ['status'] }, { fields: ['created_at'] }],
  },
);

export default BackupLog;
