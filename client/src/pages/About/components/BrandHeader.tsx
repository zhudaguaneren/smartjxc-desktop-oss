import React from 'react';
import { Typography } from 'antd';
import { motion } from 'framer-motion';
import { systemInfo } from '../data';

const { Title, Text } = Typography;

const BrandHeader: React.FC = () => {
  return (
    <motion.div
      className="about-brand-header"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.5 }}
    >
      <motion.div
        className="brand-logo"
        initial={{ scale: 0.8, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.4 }}
      >
        <div className="logo-icon">
          <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <linearGradient id="logo-gradient" x1="0" y1="0" x2="48" y2="48">
                <stop stopColor="#003a8c" />
                <stop offset="0.5" stopColor="#0050b3" />
                <stop offset="1" stopColor="#1890ff" />
              </linearGradient>
            </defs>
            <rect width="48" height="48" rx="14" fill="url(#logo-gradient)" />
            <path d="M14 16h20v4H14v-4z" fill="white" fillOpacity="0.95" />
            <path d="M14 22h20v4H14v-4z" fill="white" fillOpacity="0.85" />
            <path d="M14 28h14v4H14v-4z" fill="white" fillOpacity="0.75" />
          </svg>
        </div>
        <div className="logo-ring" />
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2, duration: 0.4 }}
      >
        <Title level={2} className="brand-name">
          {systemInfo.name}
        </Title>
      </motion.div>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.3, duration: 0.4 }}
      >
        <Text className="brand-english-name">{systemInfo.englishName}</Text>
      </motion.div>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.35, duration: 0.4 }}
      >
        <Text className="brand-description">{systemInfo.description}</Text>
      </motion.div>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.4, duration: 0.4 }}
      >
        <Text className="brand-summary">{systemInfo.summary}</Text>
      </motion.div>

      <motion.div
        className="value-tags"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.45, duration: 0.4 }}
      >
        {systemInfo.valueTags.map((tag) => (
          <span key={tag} className="value-tag">
            {tag}
          </span>
        ))}
      </motion.div>
    </motion.div>
  );
};

export default BrandHeader;
